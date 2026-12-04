import { randomUUID } from "node:crypto";

import type { Prisma, LoyaltyNotification } from "@/generated/prisma/client";

import {
  LOYALTY_NOTIFICATION_DELIVERY_LIMITS,
  LOYALTY_WHATSAPP_TEMPLATE_TYPES,
} from "./notification-delivery-config";

type NotificationCandidate = {
  id: number;
  memberId: number;
};

function validateDate(now: Date) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_DELIVERY_TIMESTAMP");
  }
}

function pendingNotificationWhere(
  now: Date,
): Prisma.LoyaltyNotificationWhereInput {
  return {
    channel: "WHATSAPP",

    type: {
      in: [...LOYALTY_WHATSAPP_TEMPLATE_TYPES],
    },

    status: "PENDING",

    scheduledFor: {
      lte: now,
    },

    OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],

    attempts: {
      lt: LOYALTY_NOTIFICATION_DELIVERY_LIMITS.maxAttempts,
    },

    recipientPhone: {
      not: null,
    },

    cancelledAt: null,

    acceptedAt: null,
    sentAt: null,
    deliveredAt: null,
    readAt: null,

    providerMessageId: null,

    lockedAt: null,
    lockToken: null,
  };
}

// Discover pending notifications without
// modifying their delivery status.

export async function loadPendingLoyaltyWhatsAppNotifications(
  tx: Prisma.TransactionClient,
  now: Date,
): Promise<NotificationCandidate[]> {
  validateDate(now);

  return tx.loyaltyNotification.findMany({
    where: pendingNotificationWhere(now),

    select: {
      id: true,
      memberId: true,
    },

    orderBy: [{ scheduledFor: "asc" }, { id: "asc" }],

    take: LOYALTY_NOTIFICATION_DELIVERY_LIMITS.batchSize,
  });
}

// Claim one notification atomically.
//
// The caller must hold the program and
// membership locks and must have verified
// current delivery eligibility.
//
// External delivery must occur only after
// the claim transaction commits.

export async function claimLoyaltyWhatsAppNotification(
  tx: Prisma.TransactionClient,
  input: {
    notificationId: number;
    memberId: number;
    now: Date;
  },
): Promise<LoyaltyNotification | null> {
  const { notificationId, memberId, now } = input;

  validateDate(now);

  for (const id of [notificationId, memberId]) {
    if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) {
      throw new Error("LOYALTY_INVALID_NOTIFICATION_ID");
    }
  }

  const notification = await tx.loyaltyNotification.findFirst({
    where: {
      ...pendingNotificationWhere(now),

      id: notificationId,
      memberId,
    },
  });

  if (!notification) {
    return null;
  }

  if (notification.attempts >= notification.maxAttempts) {
    return null;
  }

  const lockToken = randomUUID();

  const claimed = await tx.loyaltyNotification.updateMany({
    where: {
      ...pendingNotificationWhere(now),

      id: notificationId,
      memberId,

      attempts: notification.attempts,

      maxAttempts: notification.maxAttempts,
    },

    data: {
      status: "PROCESSING",

      lockedAt: now,
      lockToken,

      attempts: {
        increment: 1,
      },

      nextAttemptAt: null,
      lastError: null,
    },
  });

  if (claimed.count !== 1) {
    return null;
  }

  const record = await tx.loyaltyNotification.findFirst({
    where: {
      id: notificationId,
      memberId,

      status: "PROCESSING",
      lockToken,
    },
  });

  if (!record) {
    throw new Error("LOYALTY_NOTIFICATION_CLAIM_CONFLICT");
  }

  return record;
}
