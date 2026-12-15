import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { calculateStampExpiration } from "./dates";
import {
  day,
  monthWindows,
  normalize,
  segment,
  type Segment,
} from "./owner-insights";
export async function comparisons(tx: Prisma.TransactionClient, now: Date) {
  const rows = [];
  for (const date of monthWindows(now)) {
    rows.push([
      await tx.loyaltyMember.count({ where: { enrolledAt: date } }),
      await tx.loyaltyQualifyingVisit.count({
        where: { visitedAt: date, status: "QUALIFIED" },
      }),
      await tx.loyaltyRedemption.count({
        where: {
          redeemedAt: date,
          status: "COMPLETED",
          reversedAt: null,
          sale: { refunds: { none: { refundedAt: { lte: now } } } },
        },
      }),
    ]);
  }
  return rows;
}
export async function directory(
  tx: Prisma.TransactionClient,
  p: { stampInactivityDays: number; stampsRequired: number },
  now: Date,
  q = "",
  filter = "all",
) {
  const people = await tx.loyaltyMember.findMany({
    orderBy: [{ enrolledAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      customerId: true,
      customer: { select: { name: true } },
      status: true,
      lastQualifyingVisitAt: true,
      _count: {
        select: {
          stamps: { where: { status: "AVAILABLE", earnedAt: { lte: now } } },
          qualifyingVisits: {
            where: { status: "QUALIFIED", visitedAt: { lte: now } },
          },
          reviewCases: { where: { status: "PENDING" } },
        },
      },
      rewards: {
        where: {
          status: "AVAILABLE",
          expiresAt: { gt: now },
          issuedAt: { lte: now },
        },
        select: { expiresAt: true, type: true },
        orderBy: { expiresAt: "asc" },
      },
      walletPasses: {
        where: { status: "ACTIVE" },
        select: {
          provider: true,
          _count: { select: { appleRegistrations: true } },
        },
      },
    },
  });
  const term = normalize(q),
    key = segment(filter);
  return people
    .map((m) => {
      const last = m.lastQualifyingVisitAt,
        expires = calculateStampExpiration(last, p.stampInactivityDays);
      const stamps = expires && expires <= now ? 0 : m._count.stamps;
      const active = m.status === "ACTIVE",
        review = m._count.reviewCases > 0;
      const apple = m.walletPasses.some((w) => w.provider === "APPLE"),
        google = m.walletPasses.some((w) => w.provider === "GOOGLE"),
        registered = m.walletPasses.some(
          (w) => w.provider === "APPLE" && w._count.appleRegistrations > 0,
        );
      const count = (days: number) =>
        active
          ? m.rewards.filter((r) => +r.expiresAt <= +now + days * day).length
          : 0;
      const week = count(7),
        half = count(15),
        month = count(30);
      const flags: Record<Segment, boolean> = {
        all: true,
        active,
        near: active && !review && stamps === p.stampsRequired - 1,
        risk: active && !!last && +last <= +now - 30 * day,
        new: active && !last,
        repeat: active && m._count.qualifyingVisits >= 2,
        week: week > 0,
        half: half > 0,
        month: month > 0,
        wallet: active && (apple || google),
        review,
        paused: !active,
      };
      return {
        id: m.id,
        customer: m.customerId,
        name: m.customer.name,
        stamps,
        last,
        visits: m._count.qualifyingVisits,
        rewards: m.rewards,
        apple,
        google,
        registered,
        flags,
        week,
        half,
        month,
      };
    })
    .filter(
      (m) =>
        m.flags[key] &&
        (!term ||
          normalize(m.name).includes(term) ||
          String(m.id) === term.replace(/^#/, "")),
    );
}
