import { auth } from "@/auth";
import { redirect } from "next/navigation";
import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";
import { prisma } from "@/lib/prisma";
import { addTeffDays, getTeffToday } from "@/lib/datetime";
import { technicians, technicianPeriod } from "@/lib/admin/technicians";
import { PeriodPicker } from "../OverviewControls";
import Team from "./Team";

export default async function TechniciansPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = (await auth())?.user;
  if (user?.role !== "OWNER") redirect("/login");
  const today = getTeffToday();
  const value = technicianPeriod(today, await searchParams);
  const { current, previous } = value;
  // Appointment.date is a UTC-midnight calendar date, unlike Sale.createdAt.
  const ranges = [current, previous].map(({ from, to }) => ({
    date: { gte: new Date(from), lt: new Date(addTeffDays(to, 1)) },
  }));
  const [employees, sales] = await Promise.all([
    prisma.employee.findMany({
      select: { id: true, name: true, active: true, isBookable: true },
      orderBy: { name: "asc" },
    }),
    prisma.sale.findMany({
      where: { saleAppointments: { some: { appointment: { OR: ranges } } } },
      select: {
        id: true,
        saleAppointments: {
          select: {
            appointment: {
              select: {
                employeeId: true,
                date: true,
                startTime: true,
                customer: { select: { id: true, name: true } },
              },
            },
          },
        },
        commissions: {
          select: {
            employeeId: true,
            commissionBase: true,
            commissionAmount: true,
            status: true,
          },
        },
        tips: { select: { employeeId: true, amount: true } },
        lineItems: {
          select: { employeeId: true, itemName: true, itemType: true },
        },
      },
    }),
  ]);
  const now = technicians(employees, sales, current);
  const prior = technicians(employees, sales, previous);
  const old = new Map(prior.rows.map((r) => [r.id, r]));
  const rows = now.rows
    .filter(
      (r) =>
        (r.active && r.isBookable) ||
        r.activity.length ||
        old.get(r.id)?.activity.length,
    )
    .map((r) => ({ ...r, prior: old.get(r.id)?.production ?? 0 }));
  return (
    <main className="min-h-screen bg-neutral-100 p-4 text-neutral-900 md:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <InternalHeader userRole={user.role} userName={user.name} />
        <AdminNav userRole={user.role} />
        <div className="pt-2">
          <p className="mb-2 text-xs font-bold uppercase tracking-[.18em] text-[#205943]">
            TEFF · Administración
          </p>
          <PeriodPicker
            today={today}
            value={value}
            heading="Técnicas"
            path="/admin/technicians"
          />
        </div>
        <Team
          key={value.period + current.from + current.to}
          report={{ ...now, rows }}
          prior={prior.team}
          previousIssues={prior.issues.length}
        />
      </div>
    </main>
  );
}
