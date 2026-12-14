import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { addTeffDays, getTeffDayStart } from "@/lib/datetime";
import { report } from "@/lib/sales/history";
import { validDate } from "@/lib/sales/report";
import { workbook } from "@/lib/sales/excel";
export async function GET(req: Request) {
  const session = await auth(),
    uid = Number(session?.user?.id);
  if (!Number.isSafeInteger(uid) || uid <= 0)
    return new Response(null, { status: 401 });
  const u = await prisma.user.findUnique({
    where: { id: uid },
    select: { role: true, active: true },
  });
  const p = new URL(req.url).searchParams,
    owner = u?.role === "OWNER";
  if (
    !u?.active ||
    u.role !== session?.user.role ||
    (!owner && (u.role !== "RECEPTIONIST" || p.has("excel")))
  )
    return new Response(null, { status: 403 });
  const from = p.get("from") || "",
    to = p.get("to") || "",
    id = Number(p.get("saleId") || 0);
  if (p.has("saleId")) {
    if (!Number.isSafeInteger(id) || id <= 0)
      return new Response(null, { status: 400 });
    const sale = (await report(prisma, "", "", new URLSearchParams(), id))
      .rows[0];
    if (!sale) return new Response(null, { status: 404 });
    const commissions = owner
      ? await prisma.commission.findMany({
          where: { saleId: id },
          select: {
            employee: { select: { name: true } },
            commissionBase: true,
            commissionAmount: true,
            commissionRate: true,
            status: true,
          },
        })
      : [];
    const changes = owner
      ? await prisma.saleCorrection.findMany({
          where: { saleId: id },
          orderBy: { id: "desc" },
        })
      : [];
    const staff = owner
      ? await prisma.employee.findMany({
          where: {
            active: true,
            isBookable: true,
            compensationType: "COMMISSION",
          },
          select: { id: true, name: true },
        })
      : [];
    return Response.json({ sale, commissions, changes, staff });
  }
  if (!validDate(from) || !validDate(to) || from > to)
    return new Response(null, { status: 400 });
  const result = await report(prisma, from, to, p);
  if (p.has("excel"))
    return new Response(workbook(result.rows), {
      headers: {
        "Content-Disposition":
          'attachment; filename="TEFF-' + from + "-" + to + '.xlsx"',
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Cache-Control": "private, no-store",
      },
    });
  const size = 15,
    pages = Math.ceil(result.rows.length / size),
    page = Math.max(1, Math.min(pages, Math.floor(Number(p.get("page")) || 1)));
  const days: Record<string, { count: number; total: number }> = {};
  for (const s of result.rows) {
    const d = (days[s.day] ??= { count: 0, total: 0 });
    d.count++;
    d.total += s.finalTotal;
  }
  let previous = null;
  if (owner && p.has("compare")) {
    const diff =
      Math.round((+getTeffDayStart(to) - +getTeffDayStart(from)) / 86400000) +
      1;
    previous = (
      await report(prisma, addTeffDays(from, -diff), addTeffDays(from, -1), p)
    ).summary;
  }
  return Response.json(
    {
      ...result,
      rows: result.rows.slice((page - 1) * size, page * size),
      page,
      pages,
      days,
      previous,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
