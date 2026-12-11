import type { Prisma } from "@/generated/prisma/client";

export const LOYALTY_NOTIFICATION_CANCELLATION_REASONS = [
  "PROGRAM_INACTIVE",
  "CHANNEL_DISABLED",
  "MEMBERSHIP_UNAVAILABLE",
  "CUSTOMER_CONSENT_WITHDRAWN",
  "RECIPIENT_IDENTITY_CHANGED",
  "REWARD_UNAVAILABLE",
  "BIRTHDAY_FIRST_NAME_UNAVAILABLE",
  "REWARD_EXPIRATION_CHANGED",
  "STAMP_BALANCE_UNAVAILABLE",
  "STAMP_EXPIRATION_CHANGED",
  "REMINDER_WINDOW_PASSED",
  "REQUIRES_OWNER_REVIEW",
] as const;

export type LoyaltyNotificationCancellationReason =
  (typeof LOYALTY_NOTIFICATION_CANCELLATION_REASONS)[number];

type CancelNotificationInput = {
  notificationId: number;
  memberId: number;

  reason: LoyaltyNotificationCancellationReason;

  now: Date;
};

function isValidId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;
}

// Cancel an undelivered notification.
//
// The caller must hold the appropriate program
// and membership locks.
//
// Notifications already accepted by the provider,
// sent, delivered or read are preserved as history.

export async function cancelObsoleteLoyaltyNotification(
  tx: Prisma.TransactionClient,
  input: CancelNotificationInput,
) {
  const { notificationId, memberId, reason, now } = input;

  if (!isValidId(notificationId) || !isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_ID");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_TIMESTAMP");
  }

  if (!LOYALTY_NOTIFICATION_CANCELLATION_REASONS.includes(reason)) {
    throw new Error("LOYALTY_INVALID_CANCELLATION_REASON");
  }

  const cancelled = await tx.loyaltyNotification.updateMany({
    where: {
      id: notificationId,
      memberId,

      status: {
        in: ["PENDING", "FAILED"],
      },

      cancelledAt: null,

      acceptedAt: null,
      sentAt: null,
      deliveredAt: null,
      readAt: null,

      providerMessageId: null,

      lockedAt: null,
      lockToken: null,
    },

    data: {
      status: "CANCELLED",

      cancelledAt: now,
      cancellationReason: reason,

      nextAttemptAt: null,

      lockedAt: null,
      lockToken: null,
    },
  });

  return {
    cancelled: cancelled.count === 1,
    cancelledCount: cancelled.count,
  };
}
