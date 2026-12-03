import { Prisma, WhatsAppNotificationType } from "@/generated/prisma/client";
import { normalizeInternationalPhone } from "@/lib/international-phone";
import {
  getWhatsAppReminderTime,
  shouldQueueWhatsAppReminder,
} from "./reminders";

type QueueTransaction = Prisma.TransactionClient;

type QueueWhatsAppNotificationInput = {
  appointmentId: number;
  bookingId?: number | null;
  type: WhatsAppNotificationType;
  recipientPhone: string;
  appointmentDate: Date;
  appointmentTime: string;
  scheduledFor: Date;
  idempotencyKey: string;
};

export async function queueWhatsAppNotification(
  tx: QueueTransaction,
  input: QueueWhatsAppNotificationInput,
) {
  if (!Number.isSafeInteger(input.appointmentId) || input.appointmentId <= 0) {
    throw new Error("INVALID_APPOINTMENT_ID");
  }

  if (
    input.bookingId != null &&
    (!Number.isSafeInteger(input.bookingId) || input.bookingId <= 0)
  ) {
    throw new Error("INVALID_BOOKING_ID");
  }

  // Older or standalone appointments have no reservation-level opt-in.
  if (input.bookingId == null) {
    return null;
  }

  const recipientPhone = normalizeInternationalPhone(
    input.recipientPhone,
    "CO",
  );

  if (!recipientPhone) {
    return null;
  }

  const booking = await tx.booking.findUnique({
    where: { id: input.bookingId },
    select: {
      whatsappConsentAt: true,
      whatsappConsentPhone: true,
    },
  });

  if (
    !booking?.whatsappConsentAt ||
    booking.whatsappConsentPhone !== recipientPhone
  ) {
    return null;
  }

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.appointmentTime)) {
    throw new Error("INVALID_APPOINTMENT_TIME");
  }

  if (
    Number.isNaN(input.appointmentDate.getTime()) ||
    Number.isNaN(input.scheduledFor.getTime())
  ) {
    throw new Error("INVALID_NOTIFICATION_DATE");
  }

  if (!input.idempotencyKey.trim()) {
    throw new Error("INVALID_IDEMPOTENCY_KEY");
  }

  const existing = await tx.whatsAppNotification.findUnique({
    where: {
      idempotencyKey: input.idempotencyKey,
    },
  });

  if (existing) {
    return existing;
  }

  try {
    return await tx.whatsAppNotification.create({
      data: {
        appointmentId: input.appointmentId,
        bookingId: input.bookingId ?? null,
        type: input.type,
        recipientPhone,
        appointmentDate: input.appointmentDate,
        appointmentTime: input.appointmentTime,
        scheduledFor: input.scheduledFor,
        idempotencyKey: input.idempotencyKey,
        status: "PENDING",
      },
    });
  } catch (error) {
    // A unique conflict inside a PostgreSQL transaction aborts that
    // transaction. Let the caller retry the entire transaction safely.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new Error("WHATSAPP_QUEUE_CONFLICT");
    }

    throw error;
  }
}

type ReservationWhatsAppBooking = {
  id: number;
  whatsappConsentPhone: string | null;
};

type ReservationWhatsAppAppointment = {
  id: number;
  date: Date;
  startTime: string;
  status: string;
};

function findFirstBookedAppointment(
  appointments: readonly ReservationWhatsAppAppointment[],
) {
  return appointments
    .filter((appointment) => appointment.status === "BOOKED")
    .sort(
      (left, right) =>
        left.date.getTime() - right.date.getTime() ||
        left.startTime.localeCompare(right.startTime) ||
        left.id - right.id,
    )[0];
}

export async function reconcileReservationWhatsAppSchedule(
  tx: QueueTransaction,
  booking: ReservationWhatsAppBooking,
  appointments: readonly ReservationWhatsAppAppointment[],
  now = new Date(),
) {
  const recipientPhone = booking.whatsappConsentPhone;

  if (process.env.TEFF_WHATSAPP_QUEUE_ENABLED !== "true" || !recipientPhone) {
    return;
  }

  const firstAppointment = findFirstBookedAppointment(appointments);

  const confirmationKey = `reservation-confirmation:${booking.id}`;

  await tx.whatsAppNotification.updateMany({
    where: {
      bookingId: booking.id,
      idempotencyKey: confirmationKey,
      status: "PENDING",
      attempts: 0,
    },
    data: firstAppointment
      ? {
          appointmentId: firstAppointment.id,
          appointmentDate: firstAppointment.date,
          appointmentTime: firstAppointment.startTime,
        }
      : { status: "CANCELLED" },
  });

  // Preserve a matching reminder that is queued, in progress, or already attempted.
  const current = firstAppointment
    ? await tx.whatsAppNotification.findFirst({
        where: {
          bookingId: booking.id,
          type: "APPOINTMENT_REMINDER",
          status: { not: "CANCELLED" },
          appointmentId: firstAppointment.id,
          appointmentDate: firstAppointment.date,
          appointmentTime: firstAppointment.startTime,
          recipientPhone,
        },
        orderBy: [{ status: "desc" }, { id: "asc" }],
        select: { id: true },
      })
    : null;

  await tx.whatsAppNotification.updateMany({
    where: {
      bookingId: booking.id,
      type: "APPOINTMENT_REMINDER",
      status: "PENDING",
      ...(current ? { id: { not: current.id } } : {}),
    },
    data: { status: "CANCELLED" },
  });

  if (
    current ||
    !firstAppointment ||
    !shouldQueueWhatsAppReminder(
      firstAppointment.date,
      firstAppointment.startTime,
      now,
    )
  ) {
    return;
  }

  const { id: appointmentId, date, startTime } = firstAppointment;

  await queueWhatsAppNotification(tx, {
    appointmentId,
    bookingId: booking.id,
    recipientPhone,
    type: "APPOINTMENT_REMINDER",
    appointmentDate: date,
    appointmentTime: startTime,
    scheduledFor: getWhatsAppReminderTime(date, startTime),
    // A cancelled reminder must not block a later return to the same time.
    idempotencyKey: `reservation-reminder:${booking.id}:${crypto.randomUUID()}`,
  });
}

export async function queueInitialReservationWhatsApp(
  tx: QueueTransaction,
  booking: ReservationWhatsAppBooking,
  appointments: readonly ReservationWhatsAppAppointment[],
) {
  const recipientPhone = booking.whatsappConsentPhone;

  if (process.env.TEFF_WHATSAPP_QUEUE_ENABLED !== "true" || !recipientPhone) {
    return;
  }

  // Wait until reception has resolved every requested service.
  if (appointments.some((appointment) => appointment.status === "REQUESTED")) {
    return;
  }

  const firstAppointment = findFirstBookedAppointment(appointments);

  if (!firstAppointment) {
    return;
  }

  const now = new Date();
  const { id: appointmentId, date, startTime } = firstAppointment;
  const notification = {
    appointmentId,
    bookingId: booking.id,
    recipientPhone,
    appointmentDate: date,
    appointmentTime: startTime,
  };

  await queueWhatsAppNotification(tx, {
    ...notification,
    type: "BOOKING_CONFIRMATION",
    scheduledFor: now,
    idempotencyKey: `reservation-confirmation:${booking.id}`,
  });

  await reconcileReservationWhatsAppSchedule(tx, booking, appointments, now);
}
