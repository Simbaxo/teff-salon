import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { canCheckout } from "@/lib/auth-roles";
import {
  authorizeAttributedCheckoutTest,
  authorizeAttributedFixtureAppointments,
} from "@/lib/checkout/authorize-attributed-test";
import { isAttributedCheckoutEnabled } from "@/lib/checkout/is-attributed-checkout-enabled";
import { isLoyaltyCheckoutEnabled } from "@/lib/checkout/is-loyalty-checkout-enabled";
import { getTeffToday } from "@/lib/datetime";
import { prisma } from "@/lib/prisma";

import GroupCheckoutEditor, {
  type GroupCheckoutVisit,
} from "./GroupCheckoutEditor";

const readyStatuses = ["CHECKED_IN", "IN_PROGRESS"];

const appointmentFields = {
  id: true,
  customerId: true,
  bookingId: true,
  employeeId: true,
  status: true,
  startTime: true,
  employee: { select: { id: true, name: true } },
  appointmentServices: {
    select: {
      bookedPrice: true,
      service: { select: { id: true, nameEs: true } },
    },
  },
  appointmentAddons: {
    select: {
      id: true,
      bookedPrice: true,
      addon: { select: { id: true, nameEs: true } },
    },
  },
  saleAppointments: { select: { saleId: true }, take: 1 },
} as const;

function agendaDate(value: string | string[] | undefined) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    // Appointment dates are stored at UTC midnight for the chosen calendar day.
    const date = new Date(`${value}T00:00:00.000Z`);
    if (
      !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    ) {
      return date;
    }
  }
  return new Date(`${getTeffToday()}T00:00:00.000Z`);
}

export default async function GroupCheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!canCheckout(session.user.role)) redirect("/staff");

  const date = agendaDate((await searchParams).date);
  const productionAttribution = isAttributedCheckoutEnabled(session.user.role);
  const testAttribution = authorizeAttributedCheckoutTest(session.user);
  const rewardsEnabled = isLoyaltyCheckoutEnabled();

  const [appointments, qualifiedTechnicians] = await Promise.all([
    prisma.appointment.findMany({
      where: {
        date,
        status: { in: readyStatuses },
        saleAppointments: { none: {} },
      },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
      select: {
        ...appointmentFields,
        customer: { select: { name: true } },
        booking: {
          select: {
            appointments: {
              where: { status: { not: "CANCELLED" } },
              orderBy: [{ startTime: "asc" }, { id: "asc" }],
              select: appointmentFields,
            },
          },
        },
      },
    }),
    productionAttribution || testAttribution
      ? prisma.employee.findMany({
          where: { active: true, isBookable: true },
          select: {
            id: true,
            name: true,
            employeeServices: { select: { serviceId: true } },
          },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
  ]);

  const visits: GroupCheckoutVisit[] = [];
  for (const appointment of appointments) {
    const blocks = appointment.booking?.appointments ?? [appointment];
    // Use the first active block as the single entry for this booking.
    if (
      blocks[0]?.id !== appointment.id ||
      blocks.some(
        (block) =>
          block.customerId !== appointment.customerId ||
          !readyStatuses.includes(block.status) ||
          block.saleAppointments.length > 0,
      )
    ) {
      continue;
    }

    visits.push({
      appointmentId: appointment.id,
      customerId: appointment.customerId,
      customerName: appointment.customer.name,
      timeLabel: appointment.startTime,
      visitAppointments: blocks,
      attributedCheckoutEnabled:
        productionAttribution ||
        (testAttribution &&
          authorizeAttributedFixtureAppointments(
            blocks.map((block) => block.id),
            blocks,
          )),
      loyaltyCheckoutEnabled: rewardsEnabled,
      qualifiedTechnicians,
    });
  }

  const dateLabel = new Intl.DateTimeFormat("es-CO", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);

  return (
    <main className="min-h-screen bg-neutral-100 px-3 py-5 text-neutral-900 sm:p-6">
      <div className="mx-auto max-w-7xl">
        <Link href="/staff" className="text-sm font-semibold text-[#1F5A43]">
          ← Volver a las citas
        </Link>
        <h1 className="mt-3 text-3xl font-bold text-neutral-900">
          Cobro grupal
        </h1>
        <p className="mt-1 text-sm text-neutral-600">{dateLabel}</p>
        <GroupCheckoutEditor visits={visits} />
      </div>
    </main>
  );
}
