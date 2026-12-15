import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { createHash } from "node:crypto";
import { addTeffDays, getTeffDayStart, getTeffToday } from "@/lib/datetime";
import {
  bounds,
  december,
  validMonth,
  validPlan,
  progress,
  type Facts,
  type Plan,
} from "@/lib/receptionist/goals";
import type { Prisma } from "@/generated/prisma/client";

function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
async function read(db: Prisma.TransactionClient, month: string) {
  const record = await db.teamGoalMonth.findUnique({ where: { month } });
  const plan = record
    ? (record.plan as Plan)
    : month === "2026-12"
      ? december()
      : null;
  const { start, end } = plan ?? bounds(month);
  const range = {
    gte: getTeffDayStart(start),
    lt: getTeffDayStart(addTeffDays(end, 1)),
  };
  // Checkout persists discounted service and add-on totals separately from tips and fees.
  const result = record?.result as Facts | null;
  let facts = result;
  let sync: string | null = null;
  if (!facts && plan) {
    const sales = await db.sale.aggregate({
      where: { createdAt: range },
      _sum: { finalTotal: true },
      _count: true,
    });
    const ratings = await db.googleReview.groupBy({
      by: ["starRating"],
      where: { isActive: true, publishedAt: range },
      _count: true,
    });
    const members = plan.rules.some(
      (r) => r.enabled && r.kind === "members" && !r.manual,
    )
      ? await db.loyaltyMember.count({ where: { enrolledAt: range } })
      : 0;
    sync =
      (
        await db.googleReviewsSyncState.findFirst({
          select: { lastSuccessfulSyncAt: true },
        })
      )?.lastSuccessfulSyncAt?.toISOString() ?? null;
    facts = {
      sales: sales._sum.finalTotal ?? 0,
      count: sales._count,
      stars: ratings.reduce((s, r) => s + r.starRating * r._count, 0),
      reviews: ratings.reduce((s, r) => s + r._count, 0),
      five: ratings.find((r) => r.starRating === 5)?._count ?? 0,
      members,
    };
  }
  const version = record?.revision ?? 0;
  return {
    month,
    plan,
    facts,
    sync,
    approved: !!result,
    today: getTeffToday(),
    version,
    token: createHash("sha256")
      .update(JSON.stringify([month, version, facts]))
      .digest("hex"),
  };
}
export async function GET(req: Request) {
  const user = (await auth())?.user;
  if (!user || !["OWNER", "RECEPTIONIST"].includes(user.role))
    return reply(null, 403);
  const month = new URL(req.url).searchParams.get("month");
  if (!validMonth(month)) return reply(null, 400);
  const data = await prisma.$transaction((db) => read(db, month), {
    isolationLevel: "RepeatableRead",
  });
  if (user.role !== "OWNER" && month > data.today.slice(0, 7))
    return reply(null, 403);
  return reply(data);
}
export async function POST(req: Request) {
  const user = (await auth())?.user,
    id = Number(user?.id);
  if (user?.role !== "OWNER" || !Number.isSafeInteger(id) || id <= 0)
    return reply(null, 403);
  if (
    !req.headers.get("content-type")?.startsWith("application/json") ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return reply(null, 403);
  const b = await req.json().catch(() => null);
  if (!validMonth(b?.month) || !["approve", "save"].includes(b.action))
    return reply(null, 400);
  const month: string = b.month;
  const conflict = () =>
    reply(
      {
        error:
          "Datos actualizados o período cerrado. Vuelve a cargar las metas.",
      },
      409,
    );
  try {
    return await prisma.$transaction(
      async (db) => {
        const current = await read(db, month);
        if (current.approved || current.version !== b.version)
          return conflict();
        const approve = b.action === "approve";
        const plan: Plan = approve ? current.plan : b.plan;
        if (!validPlan(month, plan))
          return reply(
            {
              error:
                "Revisa las fechas, días de apertura, metas, montos y calificación.",
            },
            400,
          );
        const { facts, today } = current;
        if (
          approve &&
          (!facts ||
            current.token !== b.token ||
            today <= plan.end ||
            !progress(plan, facts, today).rows.length)
        )
          return conflict();
        if (
          approve &&
          plan.rules.some((r) => r.enabled && r.kind === "reviews") &&
          (!current.sync ||
            new Date(current.sync) < getTeffDayStart(addTeffDays(plan.end, 1)))
        )
          return reply(
            {
              error: "Espera una sincronización de Google posterior al cierre.",
            },
            409,
          );
        const data = {
          plan,
          updatedBy: id,
          ...(approve && facts
            ? { result: facts, approvedAt: new Date(), approvedBy: id }
            : {}),
        };
        if (!current.version)
          await db.teamGoalMonth.create({ data: { month, ...data } });
        else if (
          !(
            await db.teamGoalMonth.updateMany({
              where: { month, revision: current.version, approvedAt: null },
              data: { ...data, revision: { increment: 1 } },
            })
          ).count
        )
          return conflict();
        return reply({ ok: true });
      },
      { isolationLevel: "Serializable" },
    );
  } catch (e) {
    if (["P2002", "P2034"].includes((e as { code: string }).code))
      return conflict();
    throw e;
  }
}
