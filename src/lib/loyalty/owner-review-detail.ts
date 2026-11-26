import "server-only";

import type { Prisma } from "@/generated/prisma/client";

import { getLoyaltyReviewClosurePolicy } from "./review-closure-verification";

export async function loadOwnerReviewDetail(
  tx: Prisma.TransactionClient,
  caseId: number,
) {
  if (!Number.isSafeInteger(caseId) || caseId <= 0 || caseId > 2_147_483_647) {
    return null;
  }

  const review = await tx.loyaltyReviewCase.findFirst({
    where: {
      id: caseId,
      programId: 1,
    },

    select: {
      id: true,
      type: true,
      status: true,
      reason: true,
      metadata: true,
      programVersion: true,
      createdAt: true,
      resolvedAt: true,
      resolutionNote: true,

      member: {
        select: {
          id: true,
          status: true,

          customer: {
            select: {
              id: true,
              name: true,
              phone: true,
            },
          },
        },
      },

      sale: {
        select: {
          id: true,
          subtotal: true,
          discountTotal: true,
          finalTotal: true,
          createdAt: true,

          commissions: {
            select: {
              commissionBase: true,
              commissionRate: true,
              commissionAmount: true,
            },
          },
        },
      },

      reward: {
        select: {
          id: true,
          type: true,
          status: true,
          discountPercent: true,
          maximumDiscount: true,
          minimumPurchase: true,
          protectTechnicianCommissions: true,
          issuedAt: true,
          expiresAt: true,
        },
      },

      stamp: {
        select: {
          id: true,
          status: true,
          source: true,
          visitDate: true,
          qualifyingAmount: true,
          minimumQualifyingPurchase: true,
          earnedAt: true,
        },
      },

      redemption: {
        select: {
          id: true,
          saleId: true,
          status: true,
          eligibleSubtotal: true,
          discountAmount: true,
          finalEligibleAmount: true,
          protectedCommissionBaseAmount: true,
          redeemedAt: true,
          reversedAt: true,
        },
      },

      createdBy: {
        select: {
          id: true,
          name: true,
        },
      },

      resolvedBy: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!review) {
    return null;
  }

  // Only expose explicitly approved correction context.
  // Do not forward arbitrary JSON metadata to the UI.

  const metadata = review.metadata;

  let correctedEligibleAmount: number | null = null;
  let fullyRefunded: boolean | null = null;

  if (
    metadata !== null &&
    typeof metadata === "object" &&
    !Array.isArray(metadata)
  ) {
    if (
      typeof metadata.correctedEligibleAmount === "number" &&
      Number.isSafeInteger(metadata.correctedEligibleAmount) &&
      metadata.correctedEligibleAmount >= 0 &&
      metadata.correctedEligibleAmount <= 2_147_483_647
    ) {
      correctedEligibleAmount = metadata.correctedEligibleAmount;
    }

    if (typeof metadata.fullyRefunded === "boolean") {
      fullyRefunded = metadata.fullyRefunded;
    }
  }

  // Only retrieve audit entries directly
  // associated with this administrative case.

  const activity = await tx.loyaltyAuditLog.findMany({
    where: {
      programId: 1,
      entityType: "LoyaltyReviewCase",
      entityId: review.id,
    },

    select: {
      id: true,
      action: true,
      description: true,
      reason: true,
      actorUserId: true,
      createdAt: true,
    },

    orderBy: [{ createdAt: "desc" }, { id: "desc" }],

    take: 21,
  });

  const { metadata: _metadata, ...safeReview } = review;

  return {
    ...safeReview,

    correction: {
      correctedEligibleAmount,
      fullyRefunded,
    },

    financials: {
      commissionBase: review.sale.commissions.reduce(
        (sum, commission) => sum + commission.commissionBase,
        0,
      ),

      commissionAmount: review.sale.commissions.reduce(
        (sum, commission) => sum + commission.commissionAmount,
        0,
      ),
    },

    closurePolicy: getLoyaltyReviewClosurePolicy(review.type),

    activity: activity.slice(0, 20),

    hasMoreActivity: activity.length > 20,
  };
}

export type OwnerReviewDetail = NonNullable<
  Awaited<ReturnType<typeof loadOwnerReviewDetail>>
>;
