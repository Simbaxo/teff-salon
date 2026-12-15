import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { addTeffDays, getTeffToday, getTeffDayStart } from "@/lib/datetime";
export async function GET(req: Request) {
  const user = (await auth())?.user;
  if (!user || !["OWNER", "RECEPTIONIST"].includes(user.role))
    return new Response(null, { status: 403 });
  const today = getTeffToday();
  const status = {
    in: ["REQUESTED", "BOOKED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"],
  };
  const headers = { "Cache-Control": "private, no-store" };
  const id = new URL(req.url).searchParams.get("booking");
  if (id) {
    if (!/^\d{1,9}$/.test(id)) return new Response(null, { status: 400 });
    const item = await prisma.appointment.findFirst({
      where: { bookingId: Number(id), status },
      select: { date: true },
    });
    return Response.json(
      { date: item?.date.toISOString().slice(0, 10) },
      { headers },
    );
  }
  const recent = await prisma.booking.findMany({
    where: { appointments: { some: { status } } },
    orderBy: { id: "desc" },
    take: 3,
    select: { id: true },
  });
  const [appointments, sales] = await Promise.all([
    prisma.appointment.findMany({
      where: {
        status,
        OR: [
          {
            date: { gte: new Date(today), lt: new Date(addTeffDays(today, 1)) },
          },
          { bookingId: { in: recent.map((r) => r.id) } },
        ],
      },
      select: {
        id: true,
        bookingId: true,
        createdAt: true,
        date: true,
        startTime: true,
        status: true,
        customer: { select: { id: true, name: true } },
        appointmentServices: {
          select: { service: { select: { nameEs: true } } },
        },
      },
    }),
    prisma.sale.aggregate({
      where: {
        createdAt: {
          gte: getTeffDayStart(today),
          lt: getTeffDayStart(addTeffDays(today, 1)),
        },
      },
      _sum: { finalTotal: true },
    }),
  ]);
  return Response.json(
    { appointments, sales: sales._sum.finalTotal ?? 0, today },
    { headers },
  );
}
