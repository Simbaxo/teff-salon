import type { Prisma } from "@/generated/prisma/client";

import { LOYALTY_NOTIFICATION_DELIVERY_LIMITS } from "./notification-delivery-config";

type RecoveryInput = {
  now: Date;
};

// Recover interrupted delivery attempts.
//
// A stuck notification may already have been
// accepted by the external provider.
//
// Never automatically return uncertain
// notifications to the pending queue.

export async function recoverStuckLoyaltyNotifications(
  tx: Prisma.TransactionClient,
  input: RecoveryInput,
) {
  const { now } = input;

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_RECOVERY_TIMESTAMP");
  }

  const cutoff = new Date(
    now.getTime() -
      LOYALTY_NOTIFICATION_DELIVERY_LIMITS.lockTimeoutMinutes * 60_000,
  );

  const recovered = await tx.loyaltyNotification.updateMany({
    where: {
      channel: "WHATSAPP",

      status: "PROCESSING",

      providerMessageId: null,
      acceptedAt: null,
      sentAt: null,
      deliveredAt: null,
      readAt: null,
      cancelledAt: null,

      OR: [
        {
          lockedAt: {
            lte: cutoff,
          },
        },
        {
          lockedAt: null,
        },
        {
          lockToken: null,
        },
      ],
    },

    data: {
      status: "FAILED",

      lockedAt: null,
      lockToken: null,

      nextAttemptAt: null,

      lastError: "PROCESSING_TIMEOUT_UNCERTAIN",
    },
  });

  return {
    recoveredCount: recovered.count,
  };
}

// Reconcile pending notifications that
// have exhausted their allowed attempts.
//
// Do not perform additional provider calls.

export async function reconcileExhaustedLoyaltyNotifications(
  tx: Prisma.TransactionClient,
) {
  const exhausted = await tx.loyaltyNotification.updateMany({
    where: {
      channel: "WHATSAPP",

      status: "PENDING",

      lockedAt: null,
      lockToken: null,

      providerMessageId: null,
      sentAt: null,
      deliveredAt: null,
      readAt: null,
      cancelledAt: null,

      OR: [
        {
          attempts: {
            gte: LOYALTY_NOTIFICATION_DELIVERY_LIMITS.maxAttempts,
          },
        },
        {
          attempts: {
            gte: tx.loyaltyNotification.fields.maxAttempts,
          },
        },
      ],
    },

    data: {
      status: "FAILED",

      nextAttemptAt: null,

      lastError: "MAX_ATTEMPTS_EXHAUSTED",
    },
  });

  return {
    exhaustedCount: exhausted.count,
  };
}
