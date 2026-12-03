import type { WhatsAppNotification } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { WaiaTemplateComponent } from "./waia-client";

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const timeFormatter = new Intl.DateTimeFormat("es-CO", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "UTC",
});

const serviceSelection = {
  orderBy: { serviceId: "asc" },
  select: { service: { select: { nameEs: true } } },
} as const;

function cleanTemplateText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function formatTime(date: Date, time: string) {
  // TEFF stores the date at UTC midnight and the time as Medellín wall time.
  const day = date.toISOString().slice(0, 10);
  return timeFormatter.format(new Date(`${day}T${time}:00Z`));
}

export async function buildWhatsAppTemplateComponents(
  notification: WhatsAppNotification,
): Promise<WaiaTemplateComponent[] | null> {
  const { idempotencyKey, appointmentDate, appointmentTime } = notification;
  const wholeCancellation = idempotencyKey.startsWith(
    "reservation-cancellation:",
  );
  const reservationMessage =
    wholeCancellation ||
    idempotencyKey.startsWith("reservation-confirmation:") ||
    idempotencyKey.startsWith("reservation-reminder:");

  const appointment = await prisma.appointment.findUnique({
    where: { id: notification.appointmentId },
    select: {
      date: true,
      startTime: true,
      customer: { select: { name: true } },
      appointmentServices: serviceSelection,
      booking: {
        select: {
          appointments: {
            where: { status: wholeCancellation ? "CANCELLED" : "BOOKED" },
            orderBy: [{ date: "asc" }, { startTime: "asc" }, { id: "asc" }],
            select: {
              date: true,
              startTime: true,
              appointmentServices: serviceSelection,
            },
          },
        },
      },
    },
  });

  if (!appointment) {
    return null;
  }

  const appointments = reservationMessage
    ? (appointment.booking?.appointments ?? [])
    : [appointment];

  const services = appointments.flatMap((item) => {
    const differentDay = item.date.getTime() !== appointmentDate.getTime();
    const differentTime = item.startTime !== appointmentTime;
    const time = formatTime(item.date, item.startTime);

    const schedule = differentDay
      ? ` (${dateFormatter.format(item.date)}, ${time})`
      : differentTime
        ? ` (${time})`
        : "";

    return item.appointmentServices
      .map(({ service }) => cleanTemplateText(service.nameEs))
      .filter(Boolean)
      .map((name) => `${name}${schedule}`);
  });

  if (services.length === 0) {
    return null;
  }

  const values = [
    cleanTemplateText(appointment.customer.name) || "Cliente",
    dateFormatter.format(appointmentDate),
    formatTime(appointmentDate, appointmentTime),
    services.join(", "),
  ];

  return [
    {
      type: "body",
      parameters: values.map((value) => ({ type: "text", text: value })),
    },
  ];
}
