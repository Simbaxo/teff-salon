import { prisma } from "@/lib/prisma";
import { normalizeInternationalPhone } from "@/lib/international-phone";
import type { WhatsAppNotification } from "@/generated/prisma/client";

type ValidationResult = { valid: true } | { valid: false; reason: string };
const MAX_NOTIFICATION_LATENESS_MS = 2 * 60 * 60 * 1000;

export async function validateWhatsAppNotification(
  notification: WhatsAppNotification,
): Promise<ValidationResult> {
  const now = new Date();

  if (
    now.getTime() - notification.scheduledFor.getTime() >=
    MAX_NOTIFICATION_LATENESS_MS
  ) {
    return { valid: false, reason: "NOTIFICATION_EXPIRED" };
  }
  const appointment = await prisma.appointment.findUnique({
    where: {
      id: notification.appointmentId,
    },
    select: {
      id: true,
      bookingId: true,
      booking: {
        select: {
          whatsappConsentAt: true,
          whatsappConsentPhone: true,
        },
      },
      status: true,
      date: true,
      startTime: true,
      customer: {
        select: {
          phone: true,
        },
      },
    },
  });

  if (!appointment) {
    return {
      valid: false,
      reason: "APPOINTMENT_NOT_FOUND",
    };
  }

  if (appointment.bookingId !== notification.bookingId) {
    return {
      valid: false,
      reason: "BOOKING_CHANGED",
    };
  }

  if (
    appointment.date.getTime() !== notification.appointmentDate.getTime() ||
    appointment.startTime !== notification.appointmentTime
  ) {
    return {
      valid: false,
      reason: "APPOINTMENT_RESCHEDULED",
    };
  }

  if (
    !appointment.booking?.whatsappConsentAt ||
    appointment.booking.whatsappConsentPhone !== notification.recipientPhone
  ) {
    return {
      valid: false,
      reason: "WHATSAPP_CONSENT_MISSING",
    };
  }

  const currentPhone = appointment.customer.phone
    ? normalizeInternationalPhone(appointment.customer.phone, "CO")
    : null;

  if (currentPhone !== notification.recipientPhone) {
    return {
      valid: false,
      reason: "RECIPIENT_CHANGED",
    };
  }

  if (notification.type === "APPOINTMENT_CANCELLATION") {
    return appointment.status === "CANCELLED"
      ? { valid: true }
      : {
          valid: false,
          reason: "APPOINTMENT_NOT_CANCELLED",
        };
  }

  if (notification.type === "BOOKING_CONFIRMATION") {
    const date = appointment.date.toISOString().slice(0, 10);
    const appointmentDateTime = new Date(
      `${date}T${appointment.startTime}:00-05:00`,
    );

    if (appointmentDateTime.getTime() <= now.getTime()) {
      return { valid: false, reason: "APPOINTMENT_ALREADY_STARTED" };
    }
    return appointment.status === "BOOKED"
      ? { valid: true }
      : {
          valid: false,
          reason: "APPOINTMENT_NOT_BOOKED",
        };
  }

  if (
    notification.type === "APPOINTMENT_REMINDER" ||
    notification.type === "APPOINTMENT_RESCHEDULE"
  ) {
    if (appointment.status !== "BOOKED") {
      return {
        valid: false,
        reason: "APPOINTMENT_NOT_BOOKED",
      };
    }

    return { valid: true };
  }

  return {
    valid: false,
    reason: "UNKNOWN_NOTIFICATION_TYPE",
  };
}
