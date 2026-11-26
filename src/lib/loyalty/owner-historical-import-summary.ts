import "server-only";

import type { Prisma } from "@/generated/prisma/client";

import { LOYALTY_PROGRAM_ID } from "./constants";

export async function loadOwnerHistoricalImportSummary(
  tx: Prisma.TransactionClient,
  actorUserId: number,
) {
  if (
    !Number.isSafeInteger(actorUserId) ||
    actorUserId <= 0 ||
    actorUserId > 2_147_483_647
  ) {
    throw new Error("LOYALTY_HISTORICAL_NOT_AUTHORIZED");
  }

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
    throw new Error("LOYALTY_HISTORICAL_NOT_AUTHORIZED");
  }

  const batch = await tx.loyaltyHistoricalImport.findFirst({
    where: {
      programId: LOYALTY_PROGRAM_ID,
      status: "APPROVED",
    },

    select: {
      id: true,
      status: true,

      plannedLaunchAt: true,
      windowStart: true,
      windowEnd: true,

      claimValidityDays: true,
      claimExpiresAt: true,

      programVersion: true,

      customersEvaluated: true,
      salesEvaluated: true,
      qualifyingCredits: true,
      skippedSales: true,
      ambiguousSales: true,
      potentialRewards: true,

      minimumQualifyingPurchase: true,
      stampsRequired: true,

      rewardDiscountPercent: true,
      rewardMaximumDiscount: true,
      rewardMinimumPurchase: true,
      rewardValidityDays: true,

      approvedAt: true,
      approvalReason: true,

      approvedBy: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!batch) {
    return null;
  }

  const credits = await tx.loyaltyHistoricalCredit.findMany({
    where: {
      importId: batch.id,
    },

    select: {
      id: true,
      status: true,

      customerId: true,
      saleId: true,

      visitDate: true,
      visitedAt: true,

      qualifyingAmount: true,

      memberId: true,
      stampId: true,
      qualifyingVisitId: true,

      appliedAt: true,
      expiredAt: true,
      supersededAt: true,

      reviewRequiredAt: true,
      reviewReason: true,

      customer: {
        select: {
          id: true,
          name: true,
        },
      },
    },

    orderBy: [
      {
        customerId: "asc",
      },
      {
        visitDate: "asc",
      },
      {
        id: "asc",
      },
    ],
  });

  const now = new Date();

  const claimPeriodClosed = now >= batch.claimExpiresAt;

  const counts = {
    pending: 0,
    applied: 0,
    requiresReview: 0,
    expired: 0,
    superseded: 0,
    pendingPastDeadline: 0,
  };

  let totalQualifyingAmount = 0;

  const customerIds = new Set<number>();

  for (const credit of credits) {
    customerIds.add(credit.customerId);

    totalQualifyingAmount += credit.qualifyingAmount;

    switch (credit.status) {
      case "PENDING":
        counts.pending += 1;

        if (claimPeriodClosed) {
          counts.pendingPastDeadline += 1;
        }

        break;

      case "APPLIED":
        counts.applied += 1;
        break;

      case "REQUIRES_REVIEW":
        counts.requiresReview += 1;
        break;

      case "EXPIRED":
        counts.expired += 1;
        break;

      case "SUPERSEDED":
        counts.superseded += 1;
        break;
    }
  }

  const totalCredits = credits.length;

  const applicationPercent =
    totalCredits > 0 ? Math.round((counts.applied / totalCredits) * 100) : 0;

  const maximumInitialExposure =
    batch.potentialRewards * batch.rewardMaximumDiscount;

  const reconciled =
    totalCredits === batch.qualifyingCredits &&
    Object.values({
      pending: counts.pending,
      applied: counts.applied,
      requiresReview: counts.requiresReview,
      expired: counts.expired,
      superseded: counts.superseded,
    }).reduce((sum, value) => sum + value, 0) === totalCredits;

  return {
    batch,

    credits,

    summary: {
      totalCredits,

      eligibleCustomers: customerIds.size,

      totalQualifyingAmount,

      maximumInitialExposure,

      applicationPercent,

      claimPeriodClosed,

      reconciled,

      ...counts,
    },
  };
}

export type OwnerHistoricalImportSummary = NonNullable<
  Awaited<ReturnType<typeof loadOwnerHistoricalImportSummary>>
>;
