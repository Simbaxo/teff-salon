import "server-only";

import type {
  Prisma,
  LoyaltyNotificationStatus,
  LoyaltyNotificationChannel,
} from "@/generated/prisma/client";

import type {
  NotificationTypeFilter,
  NotificationChannelFilter,
  NotificationStatusFilter,
} from "./owner-notification-labels";

import {
  getNotificationFailureDescription,
  getNotificationCancellationDescription,
} from "./owner-notification-labels";

import type { RewardsReportingRange } from "./owner-reporting-period";

const PAGE_SIZE = 25;

type NotificationDirectoryInput = {
  actorUserId: number;

  type: NotificationTypeFilter;
  channel: NotificationChannelFilter;
  status: NotificationStatusFilter;

  query: string;
  page: number;

  range: RewardsReportingRange;
};

function parseSearchId(query: string): number | null {
  const normalized = query.replace(/^#/, "");

  if (!/^\d+$/.test(normalized)) {
    return null;
  }

  const id = Number(normalized);

  return Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
}

export async function loadOwnerNotificationDirectory(
  tx: Prisma.TransactionClient,
  input: NotificationDirectoryInput,
) {
  const { actorUserId, type, channel, status, range } = input;

  const query = input.query.trim().slice(0, 100);

  const page = input.page;

  const now = new Date();

  if (
    !Number.isSafeInteger(actorUserId) ||
    actorUserId <= 0 ||
    actorUserId > 2_147_483_647
  ) {
    throw new Error("LOYALTY_NOTIFICATION_ACTOR_INVALID");
  }

  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) {
    throw new Error("LOYALTY_NOTIFICATION_PAGE_INVALID");
  }

  // Revalidate the current administrative
  // account inside the database transaction.

  const actor = await tx.user.findUnique({
    where: {
      id: actorUserId,
    },

    select: {
      active: true,
      role: true,
    },
  });

  if (!actor || !actor.active || actor.role !== "OWNER") {
    throw new Error("LOYALTY_NOTIFICATION_ACCESS_DENIED");
  }

  const periodWhere: Prisma.LoyaltyNotificationWhereInput = {
    createdAt: {
      gte: range.start,
      lt: range.endExclusive,
      lte: now,
    },
  };

  // Calculate the complete reporting period
  // statistics independently of directory filters.

  const grouped = await tx.loyaltyNotification.groupBy({
    by: ["channel", "status"],

    where: periodWhere,

    _count: {
      _all: true,
    },
  });

  const statusCounts: Record<LoyaltyNotificationStatus, number> = {
    PENDING: 0,
    PROCESSING: 0,
    ACCEPTED: 0,
    SENT: 0,
    DELIVERED: 0,
    READ: 0,
    FAILED: 0,
    CANCELLED: 0,
  };

  const channelCounts: Record<LoyaltyNotificationChannel, number> = {
    DIGITAL_CARD: 0,
    WHATSAPP: 0,
  };

  const channelStatusCounts: Record<
    LoyaltyNotificationChannel,
    Record<LoyaltyNotificationStatus, number>
  > = {
    DIGITAL_CARD: { ...statusCounts },
    WHATSAPP: { ...statusCounts },
  };

  let total = 0;

  for (const group of grouped) {
    const count = group._count._all;

    statusCounts[group.status] += count;

    channelCounts[group.channel] += count;

    channelStatusCounts[group.channel][group.status] += count;

    total += count;
  }

  const statistics = {
    total,

    pending: statusCounts.PENDING,

    processing: statusCounts.PROCESSING,

    accepted: statusCounts.ACCEPTED,

    sent: statusCounts.SENT,

    delivered: statusCounts.DELIVERED + statusCounts.READ,

    read: statusCounts.READ,

    failed: statusCounts.FAILED,

    cancelled: statusCounts.CANCELLED,

    byStatus: statusCounts,

    byChannel: channelCounts,

    byChannelAndStatus: channelStatusCounts,
  };

  const conditions: Prisma.LoyaltyNotificationWhereInput[] = [];

  if (type !== "ALL") {
    conditions.push({ type });
  }

  if (channel !== "ALL") {
    conditions.push({ channel });
  }

  if (status !== "ALL") {
    conditions.push({ status });
  }

  if (query) {
    const search: Prisma.LoyaltyNotificationWhereInput[] = [];

    const id = parseSearchId(query);

    if (id !== null) {
      search.push({ id }, { memberId: id });
    }

    if (query.length >= 2) {
      search.push({
        member: {
          is: {
            customer: {
              is: {
                name: {
                  contains: query,
                  mode: "insensitive",
                },
              },
            },
          },
        },
      });
    }

    // Support phone searches without exposing
    // recipient phone snapshots in the results.

    const phoneDigits = query.replace(/\D/g, "");

    if (/^[+\d\s()-]+$/.test(query) && phoneDigits.length >= 4) {
      search.push({
        member: {
          is: {
            customer: {
              is: {
                phone: {
                  contains: phoneDigits,
                },
              },
            },
          },
        },
      });
    }

    if (search.length === 0) {
      return {
        statistics,
        notifications: [],
        hasNextPage: false,
        page,
        calculatedAt: now,
      };
    }

    conditions.push({
      OR: search,
    });
  }

  const notifications = await tx.loyaltyNotification.findMany({
    where: {
      ...periodWhere,
      AND: conditions,
    },

    select: {
      id: true,
      memberId: true,
      rewardId: true,
      stampId: true,

      type: true,
      channel: true,
      status: true,

      title: true,

      scheduledFor: true,

      attempts: true,
      maxAttempts: true,
      nextAttemptAt: true,

      lastError: true,
      cancellationReason: true,

      acceptedAt: true,
      sentAt: true,
      deliveredAt: true,
      readAt: true,
      cancelledAt: true,

      createdAt: true,
      updatedAt: true,

      member: {
        select: {
          customer: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
    },

    orderBy: [{ createdAt: "desc" }, { id: "desc" }],

    skip: (page - 1) * PAGE_SIZE,

    take: PAGE_SIZE + 1,
  });

  return {
    statistics,

    notifications: notifications
      .slice(0, PAGE_SIZE)
      .map(({ lastError, cancellationReason, ...item }) => ({
        ...item,

        failureDescription: getNotificationFailureDescription(lastError),

        cancellationDescription:
          getNotificationCancellationDescription(cancellationReason),
      })),

    hasNextPage: notifications.length > PAGE_SIZE,

    page,

    calculatedAt: now,
  };
}

export type OwnerNotificationDirectory = Awaited<
  ReturnType<typeof loadOwnerNotificationDirectory>
>;

export type OwnerNotificationRecord =
  OwnerNotificationDirectory["notifications"][number];
