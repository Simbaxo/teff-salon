import "server-only";

import type { LoyaltyRewardType, Prisma } from "@/generated/prisma/client";

import { addTeffDays, getTeffDayOfWeek, getTeffDayStart } from "@/lib/datetime";

import type { RewardsReportingRange } from "./owner-reporting-period";
import { REWARDS_ENROLLMENT_SOURCE_LABELS, type RewardsEnrollmentSource } from "./enrollment-attribution";

type GrowthBucket = {
  label: string;
  start: Date;
  endExclusive: Date;
  count: number;
};

type GrowthRow = {
  bucket: string;
  count: bigint;
};

type ParticipationRow = {
  enrolledMembers: bigint;
  participatingMembers: bigint;
  returningMembers: bigint;
  qualifyingPurchases: bigint;
};

export type RewardUtilization = {
  issued: number;
  redeemed: number;
  expired: number;
  percentage: number | null;
};

export type OwnerRewardsAnalytics = {
  growth: {
    granularity: "hour" | "day" | "week" | "month";
    buckets: GrowthBucket[];
    total: number;
  };

  enrollmentSources: {
    source: RewardsEnrollmentSource | null;
    label: string;
    count: number;
  }[];
  participation: {
    enrolledMembers: number;
    participatingMembers: number;
    returningMembers: number;
    qualifyingPurchases: number;
    participationRate: number | null;
    repeatPurchaseRate: number | null;
    averagePurchases: number | null;
  };

  utilization: {
    welcome: RewardUtilization;
    milestone: RewardUtilization;
    birthday: RewardUtilization;
    referral: RewardUtilization;
  };
};

function percentage(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null;

  return Math.round((numerator / denominator) * 100);
}

function shortDate(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function monthLabel(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function nextMonth(value: string) {
  const [year, month] = value.split("-").map(Number);

  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

function getGrowthGranularity(
  range: RewardsReportingRange,
): OwnerRewardsAnalytics["growth"]["granularity"] {
  const days = Math.round(
    (range.endExclusive.getTime() - range.start.getTime()) / 86_400_000,
  );

  if (range.period === "today" || days === 1) {
    return "hour";
  }

  if (range.period === "week" || days <= 14) {
    return "day";
  }

  if (range.period === "month" || days <= 90) {
    return "week";
  }

  return "month";
}

function createGrowthBuckets(
  range: RewardsReportingRange,
  granularity: OwnerRewardsAnalytics["growth"]["granularity"],
  now: Date,
): GrowthBucket[] {
  const buckets: GrowthBucket[] = [];

  if (granularity === "hour") {
    for (let hour = 0; hour < 24; hour++) {
      const start = new Date(range.start.getTime() + hour * 3_600_000);

      if (start > now) break;

      buckets.push({
        label: `${String(hour).padStart(2, "0")}:00`,

        start,

        endExclusive: new Date(start.getTime() + 3_600_000),

        count: 0,
      });
    }

    return buckets;
  }

  let cursor = range.startDate;

  while (cursor <= range.endDate) {
    let next: string;

    if (granularity === "day") {
      next = addTeffDays(cursor, 1);
    } else if (granularity === "week") {
      const dayOfWeek = getTeffDayOfWeek(cursor);

      const daysUntilMonday = dayOfWeek === 0 ? 1 : 8 - dayOfWeek;

      next = addTeffDays(cursor, daysUntilMonday);
    } else {
      next = nextMonth(cursor);
    }

    const lastDate = addTeffDays(range.endDate, 1);

    if (next > lastDate) {
      next = lastDate;
    }

    const label =
      granularity === "month"
        ? monthLabel(cursor)
        : granularity === "week"
          ? `${shortDate(cursor)} – ${shortDate(addTeffDays(next, -1))}`
          : shortDate(cursor);

    buckets.push({
      label,
      start: getTeffDayStart(cursor),
      endExclusive: getTeffDayStart(next),
      count: 0,
    });

    cursor = next;
  }

  return buckets;
}

export async function loadOwnerRewardsAnalytics(
  tx: Prisma.TransactionClient,
  range: RewardsReportingRange,
  now: Date,
): Promise<OwnerRewardsAnalytics> {
  const granularity = getGrowthGranularity(range);

  const buckets = createGrowthBuckets(range, granularity, now);

  // Membership growth is grouped directly
  // inside PostgreSQL using Medellín time.
  //
  // No individual customer records are returned.

  const growthRows = await tx.$queryRaw<GrowthRow[]>`
      SELECT
        to_char(
          date_trunc(
            ${granularity}::text,
            (
              "enrolledAt" AT TIME ZONE 'UTC'
            ) AT TIME ZONE 'America/Bogota'
          ),
          'YYYY-MM-DD"T"HH24:MI:SS'
        ) AS "bucket",

        COUNT(*)::bigint AS "count"

      FROM "LoyaltyMember"

      WHERE "enrolledAt" >= ${range.start}
        AND "enrolledAt" < ${range.endExclusive}
        AND "enrolledAt" <= ${now}

      GROUP BY 1
      ORDER BY 1
    `;

  for (const row of growthRows) {
    const start = new Date(`${row.bucket}-05:00`);

    const bucket = buckets.find(
      (item) =>
        start < item.endExclusive &&
        (granularity === "week"
          ? start.getTime() + 7 * 86_400_000 > item.start.getTime()
          : granularity === "month"
            ? row.bucket.slice(0, 7) ===
              new Date(item.start.getTime() - 5 * 3_600_000)
                .toISOString()
                .slice(0, 7)
            : start >= item.start),
    );

    if (bucket) {
      bucket.count += Number(row.count);
    }
  }

  // Use the same enrollment date range as the growth chart.
  // A null category represents a legacy record or no attribution authorization.
  const sourceRows = await tx.loyaltyMember.groupBy({
    by: ["enrollmentSource"],
    where: {
      enrolledAt: { gte: range.start, lt: range.endExclusive, lte: now },
    },
    _count: { _all: true },
  });
  const enrollmentSources = sourceRows
    .map((row) => ({
      source: row.enrollmentSource,
      label: row.enrollmentSource === null
        ? "Sin atribución"
        : REWARDS_ENROLLMENT_SOURCE_LABELS[row.enrollmentSource],
      count: row._count._all,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "es"));

  // Members enrolled by the reporting cutoff.
  //
  // Historical imported purchases before enrollment
  // are excluded from participation analytics.

  const participationRows = await tx.$queryRaw<ParticipationRow[]>`
      WITH enrolled AS (
        SELECT
          "id",
          "enrolledAt"

        FROM "LoyaltyMember"

        WHERE "enrolledAt" < ${range.endExclusive}
          AND "enrolledAt" <= ${now}
      ),

      activity AS (
        SELECT
          visit."memberId",

          COUNT(*)::bigint AS purchases,

          COUNT(
            DISTINCT visit."visitDate"
          )::bigint AS visit_days

        FROM "LoyaltyQualifyingVisit" visit

        INNER JOIN enrolled member
          ON member."id" = visit."memberId"

        WHERE visit."status" = 'QUALIFIED'
          AND visit."reversedAt" IS NULL
          AND visit."visitedAt" >= ${range.start}
          AND visit."visitedAt" < ${range.endExclusive}
          AND visit."visitedAt" <= ${now}
          AND visit."visitedAt" >= member."enrolledAt"

        GROUP BY visit."memberId"
      )

      SELECT
        (
          SELECT COUNT(*)
          FROM enrolled
        )::bigint AS "enrolledMembers",

        COUNT(*)::bigint
          AS "participatingMembers",

        COUNT(*) FILTER (
          WHERE visit_days >= 2
        )::bigint AS "returningMembers",

        COALESCE(
          SUM(purchases),
          0
        )::bigint AS "qualifyingPurchases"

      FROM activity
    `;

  const participation = participationRows[0];

  const enrolledMembers = Number(participation?.enrolledMembers ?? 0);

  const participatingMembers = Number(participation?.participatingMembers ?? 0);

  const returningMembers = Number(participation?.returningMembers ?? 0);

  const qualifyingPurchases = Number(participation?.qualifyingPurchases ?? 0);

  // Reward utilization uses the issuance cohort.
  // Each reward is counted at most once.
  //
  // A restored reward can have multiple historical
  // redemption records, so counting redemption
  // rows directly would distort utilization.

  const issuanceRange = {
    gte: range.start,
    lt: range.endExclusive,
    lte: now,
  };

  const issuedRewards = await tx.loyaltyReward.groupBy({
    by: ["type"],

    where: {
      issuedAt: issuanceRange,
    },

    _count: {
      _all: true,
    },
  });

  const redeemedRewards = await tx.loyaltyReward.groupBy({
    by: ["type"],

    where: {
      issuedAt: issuanceRange,

      status: "REDEEMED",

      redemptions: {
        some: {
          status: "COMPLETED",
          reversedAt: null,
          redeemedAt: {
            lte: now,
          },
        },
      },
    },

    _count: {
      _all: true,
    },
  });

  const expiredRewards = await tx.loyaltyReward.groupBy({
    by: ["type"],
    where: {
      issuedAt: issuanceRange,
      expiresAt: { lte: now },
      status: { in: ["AVAILABLE", "EXPIRED"] },
    },
    _count: { _all: true },
  });

  function utilization(type: LoyaltyRewardType): RewardUtilization {
    const issued =
      issuedRewards.find((item) => item.type === type)?._count._all ?? 0;

    const redeemed =
      redeemedRewards.find((item) => item.type === type)?._count._all ?? 0;

    return {
      issued,
      redeemed,
      expired: expiredRewards.find((item) => item.type === type)?._count._all ?? 0,
      percentage: percentage(redeemed, issued),
    };
  }

  return {
    growth: {
      granularity,
      buckets,

      total: buckets.reduce((sum, bucket) => sum + bucket.count, 0),
    },

    enrollmentSources,
    participation: {
      enrolledMembers,
      participatingMembers,
      returningMembers,
      qualifyingPurchases,

      participationRate: percentage(participatingMembers, enrolledMembers),

      repeatPurchaseRate: percentage(returningMembers, participatingMembers),

      averagePurchases:
        participatingMembers > 0
          ? qualifyingPurchases / participatingMembers
          : null,
    },

    utilization: {
      welcome: utilization("WELCOME"),

      milestone: utilization("VISIT_MILESTONE"),
      birthday: utilization("BIRTHDAY"),
      referral: utilization("REFERRAL"),
    },
  };
}
