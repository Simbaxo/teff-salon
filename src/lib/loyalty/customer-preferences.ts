import { randomUUID } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";

import { loadLoyaltyCustomerSession } from "./session-service";
import { appendLoyaltyAudit } from "./audit-repository";
import { isLoyaltyBirthdayCampaignEnabled } from "./birthday";
import {
  getAppointmentWhatsappPreference,
  saveAppointmentWhatsappPreference,
} from "./appointment-whatsapp-preference";

export async function updateLoyaltyCustomerPreferences(
  tx: Prisma.TransactionClient,
  input: {
    token: string | null | undefined;
    whatsappConsent: boolean;
    appointmentWhatsappConsent?: boolean;
    birthdayMonthDay?: string | null;
    now: Date;
  },
) {
  const {
    token,
    whatsappConsent,
    appointmentWhatsappConsent,
    birthdayMonthDay,
    now,
  } = input;

  if (
    typeof whatsappConsent !== "boolean" ||
    (appointmentWhatsappConsent !== undefined &&
      typeof appointmentWhatsappConsent !== "boolean")
  ) {
    throw new Error("LOYALTY_INVALID_CONSENT");
  }

  // Authenticate and lock the current membership.

  const session = await loadLoyaltyCustomerSession(tx, token, now);

  if (!session) {
    return {
      success: false as const,
      reason: "AUTHENTICATION_REQUIRED",
      message: "Ingresa nuevamente a TEFF Rewards.",
    };
  }

  const { member, program } = session;

  const rewardsConsentChanged = member.whatsappConsent !== whatsappConsent;
  const previousAppointmentConsent = getAppointmentWhatsappPreference(member);
  const appointmentConsentChanged =
    appointmentWhatsappConsent !== undefined &&
    appointmentWhatsappConsent !== previousAppointmentConsent;

  if (appointmentConsentChanged) {
    await saveAppointmentWhatsappPreference(
      tx,
      session,
      appointmentWhatsappConsent,
      now,
    );
  }

  if (rewardsConsentChanged) {
    await tx.loyaltyMember.update({
      where: {
        id: member.id,
      },
      data: {
        whatsappConsent,
        whatsappConsentUpdatedAt: now,
      },
    });

    await appendLoyaltyAudit(tx, {
      memberId: member.id,
      actorUserId: null,

      action: "CONSENT_UPDATED",

      entityType: "LoyaltyMember",
      entityId: member.id,

      description:
        "Preferencias de comunicaciones actualizadas por el cliente.",

      previousState: {
        whatsappConsent: member.whatsappConsent,
      },

      newState: {
        whatsappConsent,
        updatedAt: now.toISOString(),
      },

      programVersion: program.version,

      idempotencyKey: `loyalty-audit:customer-consent:${member.id}:${randomUUID()}`,
    });
  }

  let savedBirthdayMonthDay: string | null | undefined;
  let birthdayChanged = false;
  if (isLoyaltyBirthdayCampaignEnabled()) {
    const where = { memberId: member.id };
    const birthday = await tx.loyaltyMemberBirthday.findUnique({
      where,
      select: { monthDay: true },
    });
    savedBirthdayMonthDay = birthday?.monthDay ?? null;

    if (birthdayMonthDay !== undefined && birthdayMonthDay !== savedBirthdayMonthDay) {
      if (birthdayMonthDay === null) {
        await tx.loyaltyMemberBirthday.delete({ where });
      } else {
        await tx.loyaltyMemberBirthday.upsert({
          where,
          create: { ...where, monthDay: birthdayMonthDay },
          update: { monthDay: birthdayMonthDay },
        });
      }
      savedBirthdayMonthDay = birthdayMonthDay;
      birthdayChanged = true;
    }
  }

  // Cancel pending Rewards WhatsApp messages.
  // This does not affect appointment notifications
  // or digital card notifications.

  let cancelledNotifications = 0;

  if (!whatsappConsent) {
    const cancelled = await tx.loyaltyNotification.updateMany({
      where: {
        memberId: member.id,
        channel: "WHATSAPP",

        status: {
          in: ["PENDING", "FAILED"],
        },

        // Preserve notifications already accepted by the provider.
        providerMessageId: null,
        acceptedAt: null,
        sentAt: null,
        deliveredAt: null,
        readAt: null,
      },

      data: {
        status: "CANCELLED",
        cancelledAt: now,

        cancellationReason: "CUSTOMER_CONSENT_WITHDRAWN",

        nextAttemptAt: null,
        lockedAt: null,
        lockToken: null,
      },
    });

    cancelledNotifications = cancelled.count;
  }

  return {
    success: true as const,

    data: {
      whatsappConsent,
      appointmentWhatsappConsent:
        (appointmentWhatsappConsent ?? previousAppointmentConsent) === true,
      birthdayMonthDay: savedBirthdayMonthDay,
      changed: rewardsConsentChanged || appointmentConsentChanged || birthdayChanged,
      cancelledNotifications,
    },
  };
}
