import "server-only";

import type { Prisma } from "@/generated/prisma/client";

import { loadLoyaltyProgram } from "./program-repository";

import type { RewardsReportingRange } from "./owner-reporting-period";

import { loadOwnerRewardsAnalytics } from "./owner-rewards-analytics";
import { loadOwnerRewardsCampaigns } from "./owner-rewards-campaigns";
import { loadOwnerRewardsFinancials } from "./owner-rewards-financials";

export async function loadOwnerRewardsSummary(
  tx: Prisma.TransactionClient,
  range: RewardsReportingRange,
  now: Date = new Date(),
  section = "all",
) {
  const configuration = await loadLoyaltyProgram(tx, "SHARED");

  if (!configuration.success) {
    return {
      available: false as const,
      message: configuration.message,
    };
  }

  const program = configuration.data;

  const dateRange = {
    gte: range.start,
    lt: range.endExclusive,
    lte: now,
  };

  // Current membership totals.
  // These are current balances, independent
  // of the selected reporting period.

  const memberships = await tx.loyaltyMember.groupBy({
    by: ["status"],

    _count: {
      _all: true,
    },
  });

  const activeMembers =
    memberships.find((item) => item.status === "ACTIVE")?._count._all ?? 0;

  const suspendedMembers =
    memberships.find((item) => item.status === "SUSPENDED")?._count._all ?? 0;

  // Enrollments during the reporting period.

  const newMembers = await tx.loyaltyMember.count({
    where: {
      enrolledAt: dateRange,
    },
  });

  // Recorded qualifying purchases.

  const qualifyingVisits = await tx.loyaltyQualifyingVisit.count({
    where: {
      visitedAt: dateRange,
      status: "QUALIFIED",
    },
  });

  // Stamps earned during the reporting period.
  // Include stamps subsequently consumed or expired,
  // but exclude reversed stamps.

  const stampsEarned = await tx.loyaltyStamp.count({
    where: {
      earnedAt: dateRange,

      status: {
        in: ["AVAILABLE", "CONSUMED", "EXPIRED"],
      },
    },
  });

  // Rewards issued during the reporting period.
  // This is issuance activity, not current availability.

  const issuedRewards = await tx.loyaltyReward.groupBy({
    by: ["type"],

    where: {
      issuedAt: dateRange,
    },

    _count: {
      _all: true,
    },
  });

  const welcomeRewardsIssued =
    issuedRewards.find((item) => item.type === "WELCOME")?._count._all ?? 0;

  const milestoneRewardsIssued =
    issuedRewards.find((item) => item.type === "VISIT_MILESTONE")?._count
      ._all ?? 0;

  // Only completed redemptions contribute
  // to the confirmed redemption summary.

  const birthdayRewardsIssued =
    issuedRewards.find((item) => item.type === "BIRTHDAY")?._count._all ?? 0;
  const referralRewardsIssued =
    issuedRewards.find((item) => item.type === "REFERRAL")?._count._all ?? 0;

  const redemptionSummary = await tx.loyaltyRedemption.aggregate({
    where: {
      redeemedAt: dateRange,
      status: "COMPLETED",
      reversedAt: null,
      sale: { refunds: { none: { refundedAt: { lte: now } } } },
    },

    _count: {
      _all: true,
    },

    _sum: {
      discountAmount: true,
      eligibleSubtotal: true,
      finalEligibleAmount: true,
      protectedCommissionBaseAmount: true,
    },
  });

  // Outstanding reward records.
  // These amounts represent preliminary exposure,
  // not guaranteed redemption eligibility.

  const outstandingRewards = await tx.loyaltyReward.aggregate({
    where: {
      status: "AVAILABLE",

      expiresAt: {
        gt: now,
      },

      member: {
        is: {
          status: "ACTIVE",
        },
      },
    },

    _count: {
      _all: true,
    },

    _sum: {
      maximumDiscount: true,
    },
  });

  const expiringRewards = await tx.loyaltyReward.count({
    where: {
      status: "AVAILABLE",

      expiresAt: {
        gt: now,

        lte: new Date(now.getTime() + 7 * 86400000),
      },

      member: {
        is: {
          status: "ACTIVE",
        },
      },
    },
  });

  const analytics = ["all", "retention", "campaigns"].includes(section)
    ? await loadOwnerRewardsAnalytics(tx, range, now)
    : null;

  const campaigns = ["all", "campaigns"].includes(section)
    ? await loadOwnerRewardsCampaigns(tx, range, now)
    : null;

  const financials = ["all", "finance"].includes(section)
    ? await loadOwnerRewardsFinancials(tx, range, now)
    : null;

  const pendingReviewCases = await tx.loyaltyReviewCase.count({
    where: {
      programId: 1,
      status: "PENDING",
    },
  });

  return {
    available: true as const,

    administration: {
      pendingReviewCases,
    },

    analytics,
    campaigns,
    financials,

    program: {
      name: program.name,
      status: program.status,
      version: program.version,
      launchedAt: program.launchedAt,
      stampsRequired: program.stampsRequired,
      minimumQualifyingPurchase: program.minimumQualifyingPurchase,
      welcomeDiscountPercent: program.welcomeDiscountPercent,
      rewardDiscountPercent: program.rewardDiscountPercent,
    },

    membership: {
      activeMembers,
      suspendedMembers,

      totalMembers: activeMembers + suspendedMembers,

      newMembers,
    },

    activity: {
      qualifyingVisits,
      stampsEarned,
      welcomeRewardsIssued,
      milestoneRewardsIssued,

      birthdayRewardsIssued,
      referralRewardsIssued,

      totalRewardsIssued: issuedRewards.reduce(
        (total, row) => total + row._count._all,
        0,
      ),

      rewardsRedeemed: redemptionSummary._count._all,
    },

    financial: {
      discountsGranted: redemptionSummary._sum.discountAmount ?? 0,

      eligibleSubtotal: redemptionSummary._sum.eligibleSubtotal ?? 0,

      finalEligibleAmount: redemptionSummary._sum.finalEligibleAmount ?? 0,

      protectedCommissionBase:
        redemptionSummary._sum.protectedCommissionBaseAmount ?? 0,
    },

    outstanding: {
      recordedRewards: outstandingRewards._count._all,

      maximumPotentialDiscount: outstandingRewards._sum.maximumDiscount ?? 0,

      expiringRewards,
    },

    calculatedAt: now,
  };
}
