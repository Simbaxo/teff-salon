import type { Prisma, LoyaltyReviewCaseType } from "@/generated/prisma/client";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyReviewRestrictionInput = {
  memberId: number;
  saleId?: number;
  reconcilingRefundSaleId?: number;
};

export type LoyaltyPendingReview = {
  id: number;
  memberId: number | null;
  saleId: number;

  rewardId: number | null;
  stampId: number | null;
  redemptionId: number | null;

  type: LoyaltyReviewCaseType;
};

export type LoyaltyReviewRestrictions = {
  pendingCaseIds: number[];

  restrictedRewardIds: number[];
  restrictedStampIds: number[];
  restrictedRedemptionIds: number[];

  saleRequiresReview: boolean;

  blockStampAccumulation: boolean;
  blockMilestoneIssuance: boolean;
  blockAllRedemptions: boolean;
  blockWelcomeIssuance: boolean;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function sortedIds(values: Set<number>): number[] {
  return [...values].sort((a, b) => a - b);
}

// Evaluate restrictions without modifying
// loyalty balances or administrative cases.

export function evaluateLoyaltyReviewRestrictions(
  reviews: readonly LoyaltyPendingReview[],
  input: LoyaltyReviewRestrictionInput,
): LoyaltyReviewRestrictions {
  const { memberId, saleId } = input;

  if (!isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_REVIEW_RESTRICTION_MEMBER");
  }

  if (saleId !== undefined && !isValidId(saleId)) {
    throw new Error("LOYALTY_INVALID_REVIEW_RESTRICTION_SALE");
  }

  const pendingCaseIds = new Set<number>();
  const restrictedRewardIds = new Set<number>();
  const restrictedStampIds = new Set<number>();
  const restrictedRedemptionIds = new Set<number>();

  let saleRequiresReview = false;

  let blockStampAccumulation = false;
  let blockMilestoneIssuance = false;
  let blockAllRedemptions = false;
  let blockWelcomeIssuance = false;

  for (const review of reviews) {
    if (!isValidId(review.id) || !isValidId(review.saleId)) {
      throw new Error("LOYALTY_INVALID_PENDING_REVIEW_IDENTITY");
    }

    const belongsToMember = review.memberId === memberId;

    const belongsToSale = saleId !== undefined && review.saleId === saleId;

    if (!belongsToMember && !belongsToSale) {
      throw new Error("LOYALTY_UNRELATED_PENDING_REVIEW");
    }

    for (const id of [
      review.memberId,
      review.rewardId,
      review.stampId,
      review.redemptionId,
    ]) {
      if (id !== null && !isValidId(id)) {
        throw new Error("LOYALTY_INVALID_PENDING_REVIEW_REFERENCE");
      }
    }

    if (
      review.memberId === null &&
      (review.type !== "AMBIGUOUS_CUSTOMER_ATTRIBUTION" ||
        review.rewardId !== null ||
        review.stampId !== null ||
        review.redemptionId !== null)
    ) {
      throw new Error("LOYALTY_INCONSISTENT_PENDING_REVIEW");
    }

    pendingCaseIds.add(review.id);

    // Any unresolved review involving the
    // current sale prevents additional
    // loyalty changes for that sale.

    if (belongsToSale) {
      saleRequiresReview = true;
    }

    // Do not apply another customer's
    // account restrictions to this member.

    if (!belongsToMember) {
      continue;
    }

    if (review.rewardId !== null) {
      restrictedRewardIds.add(review.rewardId);
    }

    if (review.stampId !== null) {
      restrictedStampIds.add(review.stampId);
    }

    if (review.redemptionId !== null) {
      restrictedRedemptionIds.add(review.redemptionId);
    }

    switch (review.type) {
      case "REDEEMED_REWARD_INVALIDATED":
      case "PARTIAL_REFUND":
      case "REWARD_RESTORATION_BLOCKED": {
        if (review.rewardId === null || review.redemptionId === null) {
          throw new Error("LOYALTY_INCONSISTENT_PENDING_REVIEW");
        }

        if (
          review.type === "REDEEMED_REWARD_INVALIDATED" &&
          review.stampId === null
        ) {
          throw new Error("LOYALTY_INCONSISTENT_PENDING_REVIEW");
        }

        break;
      }

      case "WELCOME_REFUND_VERIFICATION": {
        if (review.rewardId === null || review.redemptionId === null) {
          throw new Error("LOYALTY_INCONSISTENT_PENDING_REVIEW");
        }

        blockWelcomeIssuance = true;

        break;
      }

      case "INCONSISTENT_ACTIVITY": {
        blockStampAccumulation = true;
        blockMilestoneIssuance = true;

        // If the affected reward cannot be
        // identified, fail closed for redemption.

        if (review.rewardId === null) {
          blockAllRedemptions = true;
        }

        break;
      }

      case "AMBIGUOUS_CUSTOMER_ATTRIBUTION": {
        // Do not issue a welcome reward while
        // the member's purchase attribution
        // remains uncertain.

        blockWelcomeIssuance = true;

        break;
      }

      case "MANUAL_STAMP_REVIEW": {
        if (review.stampId === null) {
          throw new Error("LOYALTY_INCONSISTENT_PENDING_REVIEW");
        }

        // Prevent uncertain stamps from being
        // consumed into a new milestone reward.

        blockMilestoneIssuance = true;

        break;
      }

      default: {
        throw new Error("LOYALTY_UNKNOWN_PENDING_REVIEW_TYPE");
      }
    }
  }

  return {
    pendingCaseIds: sortedIds(pendingCaseIds),

    restrictedRewardIds: sortedIds(restrictedRewardIds),

    restrictedStampIds: sortedIds(restrictedStampIds),

    restrictedRedemptionIds: sortedIds(restrictedRedemptionIds),

    saleRequiresReview,

    blockStampAccumulation: blockStampAccumulation || saleRequiresReview,

    blockMilestoneIssuance,

    blockAllRedemptions: blockAllRedemptions || saleRequiresReview,

    blockWelcomeIssuance,
  };
}

// Load pending administrative restrictions
// using a single read-only database query.
//
// The caller must hold the appropriate
// program and membership transaction locks.

export async function loadLoyaltyReviewRestrictions(
  tx: Prisma.TransactionClient,
  input: LoyaltyReviewRestrictionInput,
): Promise<LoyaltyReviewRestrictions> {
  const { memberId, saleId } = input;

  if (!isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_REVIEW_RESTRICTION_MEMBER");
  }

  if (saleId !== undefined && !isValidId(saleId)) {
    throw new Error("LOYALTY_INVALID_REVIEW_RESTRICTION_SALE");
  }

  const reviews = await tx.loyaltyReviewCase.findMany({
    where: {
      programId: 1,
      status: "PENDING",

      OR: [{ memberId }, ...(saleId !== undefined ? [{ saleId }] : [])],
    },

    select: {
      id: true,
      memberId: true,
      saleId: true,

      rewardId: true,
      stampId: true,
      redemptionId: true,

      type: true,
    },

    orderBy: {
      id: "asc",
    },
  });

  const restrictions = evaluateLoyaltyReviewRestrictions(reviews, input);

  const pendingRefund = await tx.saleRefund.findFirst({
    where: {
      ...(input.reconcilingRefundSaleId !== undefined
        ? {
            saleId: {
              not: input.reconcilingRefundSaleId,
            },
          }
        : {}),
      loyaltyReconciliation: {
        in: ["PENDING", "REQUIRES_REVIEW"],
      },
      sale: {
        OR: [
          {
            loyaltyQualifyingVisits: {
              some: { memberId },
            },
          },
          {
            loyaltyStamps: {
              some: { memberId },
            },
          },
          {
            loyaltyRedemption: {
              is: { memberId },
            },
          },
        ],
      },
    },
    select: {
      id: true,
    },
  });

  if (pendingRefund) {
    return {
      ...restrictions,
      blockStampAccumulation: true,
      blockMilestoneIssuance: true,
      blockAllRedemptions: true,
      blockWelcomeIssuance: true,
    };
  }

  // Historical credits awaiting administrative review
  // must not be bypassed through normal milestone issuance.
  //
  // Only inspect credits belonging to this member's
  // customer identity and the currently approved import.

  const blockedHistoricalCredit = await tx.loyaltyHistoricalCredit.findFirst({
    where: {
      status: "REQUIRES_REVIEW",

      historicalImport: {
        programId: 1,
        status: "APPROVED",
      },

      customer: {
        loyaltyMember: {
          is: {
            id: memberId,
          },
        },
      },
    },

    select: {
      id: true,
    },
  });

  if (!blockedHistoricalCredit) {
    return restrictions;
  }

  return {
    ...restrictions,

    blockMilestoneIssuance: true,
  };
}

// Check whether an individual reward is
// restricted by a pending administrative case.

export function isLoyaltyRewardRestricted(
  restrictions: LoyaltyReviewRestrictions,
  rewardId: number,
): boolean {
  if (!isValidId(rewardId)) {
    throw new Error("LOYALTY_INVALID_RESTRICTED_REWARD_ID");
  }

  return (
    restrictions.blockAllRedemptions ||
    restrictions.restrictedRewardIds.includes(rewardId)
  );
}
