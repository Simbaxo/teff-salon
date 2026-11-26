import type { Prisma } from "@/generated/prisma/client";

const PAGE_SIZE = 20;
const MAX_DATABASE_INTEGER = 2_147_483_647;

function validateId(value: number) {
  if (
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > MAX_DATABASE_INTEGER
  ) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_ID");
  }
}

function validateDate(now: Date) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_TIMESTAMP");
  }
}

// Only expose digital card notifications
// that have become available to the customer.
//
// Callers must authenticate the Rewards session
// before invoking these functions.

function visibleNotifications(
  memberId: number,
  now: Date,
): Prisma.LoyaltyNotificationWhereInput {
  validateId(memberId);
  validateDate(now);

  return {
    memberId,

    channel: "DIGITAL_CARD",

    status: {
      in: ["DELIVERED", "READ"],
    },

    scheduledFor: {
      lte: now,
    },

    cancelledAt: null,
  };
}

export async function countUnreadLoyaltyNotifications(
  tx: Prisma.TransactionClient,
  memberId: number,
  now: Date,
): Promise<number> {
  return tx.loyaltyNotification.count({
    where: {
      ...visibleNotifications(memberId, now),

      status: "DELIVERED",
      readAt: null,
    },
  });
}

type CustomerNotificationsInput = {
  memberId: number;
  now: Date;
  beforeId?: number | null;
};

export async function loadLoyaltyCustomerNotifications(
  tx: Prisma.TransactionClient,
  input: CustomerNotificationsInput,
) {
  const { memberId, now } = input;

  const beforeId = input.beforeId ?? null;

  if (beforeId !== null) {
    validateId(beforeId);
  }

  const notifications = await tx.loyaltyNotification.findMany({
    where: {
      ...visibleNotifications(memberId, now),

      ...(beforeId !== null
        ? {
            id: {
              lt: beforeId,
            },
          }
        : {}),
    },

    orderBy: {
      id: "desc",
    },

    take: PAGE_SIZE + 1,

    select: {
      id: true,
      type: true,

      title: true,
      message: true,
      actionUrl: true,

      createdAt: true,
      deliveredAt: true,
      readAt: true,
    },
  });

  const hasMore = notifications.length > PAGE_SIZE;

  const items = notifications.slice(0, PAGE_SIZE);

  return {
    notifications: items,

    hasMore,

    nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
  };
}

export async function markLoyaltyNotificationRead(
  tx: Prisma.TransactionClient,
  input: {
    memberId: number;
    notificationId: number;
    now: Date;
  },
) {
  const { memberId, notificationId, now } = input;

  validateId(notificationId);

  const result = await tx.loyaltyNotification.updateMany({
    where: {
      ...visibleNotifications(memberId, now),

      id: notificationId,

      status: "DELIVERED",
      readAt: null,
    },

    data: {
      status: "READ",
      readAt: now,
    },
  });

  return {
    updatedCount: result.count,
  };
}

export async function markAllLoyaltyNotificationsRead(
  tx: Prisma.TransactionClient,
  input: {
    memberId: number;
    now: Date;
  },
) {
  const { memberId, now } = input;

  const result = await tx.loyaltyNotification.updateMany({
    where: {
      ...visibleNotifications(memberId, now),

      status: "DELIVERED",
      readAt: null,
    },

    data: {
      status: "READ",
      readAt: now,
    },
  });

  return {
    updatedCount: result.count,
  };
}

export type LoyaltyCustomerNotifications = Awaited<
  ReturnType<typeof loadLoyaltyCustomerNotifications>
>;
