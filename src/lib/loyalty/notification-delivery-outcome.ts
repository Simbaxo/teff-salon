import type { Prisma } from "@/generated/prisma/client";

import { LOYALTY_NOTIFICATION_DELIVERY_LIMITS } from "./notification-delivery-config";

import type {
  LoyaltyNotificationDeliveryResult,
  LoyaltyDeliveryFailureReason,
} from "./notification-delivery-adapter";

type DeliveryOutcomeInput = {
  notificationId: number;
  memberId: number;
  lockToken: string;

  result: LoyaltyNotificationDeliveryResult;

  now: Date;
};

const safeRetryReasons = new Set<LoyaltyDeliveryFailureReason>([
  "PROVIDER_RATE_LIMITED",
  "PROVIDER_TEMPORARY_ERROR",
]);

const allowedFailureReasons = new Set<LoyaltyDeliveryFailureReason>([
  "PROVIDER_RATE_LIMITED",
  "PROVIDER_TEMPORARY_ERROR",
  "PROVIDER_REJECTED",
  "PROVIDER_TIMEOUT_UNCERTAIN",
  "DELIVERY_CONFIGURATION_ERROR",
  "PROCESSING_TIMEOUT_UNCERTAIN",
]);

function isValidId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;
}

// Persist the outcome of an external delivery attempt.
//
// Only the worker holding the exact claim token
// may finalize the notification.
//
// Provider acceptance is not delivery confirmation.

export async function recordLoyaltyNotificationOutcome(
  tx: Prisma.TransactionClient,
  input: DeliveryOutcomeInput,
) {
  const { notificationId, memberId, lockToken, result, now } = input;

  if (
    !isValidId(notificationId) ||
    !isValidId(memberId) ||
    typeof lockToken !== "string" ||
    !lockToken.trim()
  ) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_CLAIM");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_DELIVERY_TIMESTAMP");
  }

  const claimWhere: Prisma.LoyaltyNotificationWhereInput = {
    id: notificationId,
    memberId,

    channel: "WHATSAPP",
    status: "PROCESSING",

    lockToken,

    lockedAt: {
      lte: now,
    },

    providerMessageId: null,

    sentAt: null,
    deliveredAt: null,
    readAt: null,
    cancelledAt: null,
  };

  const notification = await tx.loyaltyNotification.findFirst({
    where: claimWhere,

    select: {
      attempts: true,
      maxAttempts: true,
    },
  });

  if (!notification) {
    return {
      status: "CLAIM_LOST" as const,
      updated: false,
      nextAttemptAt: null,
    };
  }

  // A successful provider response means
  // SENT, not DELIVERED or READ.

  if (result.accepted) {
    if (
      typeof result.providerMessageId !== "string" ||
      !result.providerMessageId.startsWith("local-test:") ||
      result.providerMessageId.length > 255
    ) {
      throw new Error("LOYALTY_INVALID_PROVIDER_MESSAGE_ID");
    }

    const updated = await tx.loyaltyNotification.updateMany({
      where: claimWhere,

      data: {
        status: "SENT",

        providerMessageId: result.providerMessageId,

        sentAt: now,

        lockedAt: null,
        lockToken: null,
        nextAttemptAt: null,

        lastError: null,
      },
    });

    return {
      status: updated.count === 1 ? ("SENT" as const) : ("CLAIM_LOST" as const),

      updated: updated.count === 1,

      nextAttemptAt: null,
    };
  }

  // Never persist unrestricted provider errors.

  const reason = allowedFailureReasons.has(result.reason)
    ? result.reason
    : "PROVIDER_TIMEOUT_UNCERTAIN";

  const maximumAttempts = Math.min(
    notification.maxAttempts,
    LOYALTY_NOTIFICATION_DELIVERY_LIMITS.maxAttempts,
  );

  const canRetry =
    result.retryable === true &&
    safeRetryReasons.has(reason) &&
    notification.attempts < maximumAttempts;

  const retryDelays = LOYALTY_NOTIFICATION_DELIVERY_LIMITS.retryDelayMinutes;

  const delayMinutes =
    retryDelays[
      Math.min(Math.max(notification.attempts - 1, 0), retryDelays.length - 1)
    ];

  const nextAttemptAt = canRetry
    ? new Date(now.getTime() + delayMinutes * 60_000)
    : null;

  const updated = await tx.loyaltyNotification.updateMany({
    where: claimWhere,

    data: {
      status: canRetry ? "PENDING" : "FAILED",

      nextAttemptAt,

      lockedAt: null,
      lockToken: null,

      lastError: reason,
    },
  });

  return {
    status:
      updated.count !== 1
        ? ("CLAIM_LOST" as const)
        : canRetry
          ? ("RETRY_SCHEDULED" as const)
          : ("FAILED" as const),

    updated: updated.count === 1,

    nextAttemptAt: updated.count === 1 ? nextAttemptAt : null,
  };
}
