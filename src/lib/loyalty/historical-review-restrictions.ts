import type { Prisma } from "@/generated/prisma/client";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyHistoricalReviewInput = {
  saleIds: readonly number[];
};

export type LoyaltyHistoricalReviewRestrictions = {
  requiresOwnerReview: boolean;

  pendingCaseIds: number[];

  restrictedSaleIds: number[];
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

// Normalize the sale identifiers supplied by
// trusted server-side loyalty services.

export function normalizeLoyaltyHistoricalSaleIds(
  saleIds: readonly number[],
): number[] {
  if (!Array.isArray(saleIds)) {
    throw new Error("LOYALTY_INVALID_HISTORICAL_SALE_COLLECTION");
  }

  for (const saleId of saleIds) {
    if (!isValidId(saleId)) {
      throw new Error("LOYALTY_INVALID_HISTORICAL_REVIEW_SALE_ID");
    }
  }

  return [...new Set(saleIds)].sort((a, b) => a - b);
}

// Check pending administrative reviews involving
// the historical sales supporting a loyalty operation.
//
// This includes cases without an identified member.
//
// The supplied sales must come from trusted,
// persisted purchase or stamp history.
//
// This function does not establish customer
// attribution or modify administrative cases.
//
// Required preconditions:
// - Appropriate program and membership locks.
// - Consistent transaction snapshot.
// - Trusted historical sale identifiers.

export async function loadLoyaltyHistoricalReviewRestrictions(
  tx: Prisma.TransactionClient,
  input: LoyaltyHistoricalReviewInput,
): Promise<LoyaltyHistoricalReviewRestrictions> {
  const saleIds = normalizeLoyaltyHistoricalSaleIds(input.saleIds);

  // Avoid database queries when there are
  // no historical sales to investigate.

  if (saleIds.length === 0) {
    return {
      requiresOwnerReview: false,
      pendingCaseIds: [],
      restrictedSaleIds: [],
    };
  }

  const reviews = await tx.loyaltyReviewCase.findMany({
    where: {
      programId: 1,
      status: "PENDING",

      saleId: {
        in: saleIds,
      },
    },

    select: {
      id: true,
      saleId: true,
      memberId: true,

      rewardId: true,
      stampId: true,
      redemptionId: true,

      type: true,
    },

    orderBy: {
      id: "asc",
    },
  });

  const requestedSaleIds = new Set(saleIds);

  const pendingCaseIds = new Set<number>();

  const restrictedSaleIds = new Set<number>();

  for (const review of reviews) {
    if (!isValidId(review.id) || !isValidId(review.saleId)) {
      throw new Error("LOYALTY_INVALID_HISTORICAL_REVIEW_IDENTITY");
    }

    if (!requestedSaleIds.has(review.saleId)) {
      throw new Error("LOYALTY_UNRELATED_HISTORICAL_REVIEW");
    }

    for (const id of [
      review.memberId,
      review.rewardId,
      review.stampId,
      review.redemptionId,
    ]) {
      if (id !== null && !isValidId(id)) {
        throw new Error("LOYALTY_INVALID_HISTORICAL_REVIEW_REFERENCE");
      }
    }

    if (
      review.memberId === null &&
      (review.type !== "AMBIGUOUS_CUSTOMER_ATTRIBUTION" ||
        review.rewardId !== null ||
        review.stampId !== null ||
        review.redemptionId !== null)
    ) {
      throw new Error("LOYALTY_INCONSISTENT_HISTORICAL_REVIEW");
    }

    pendingCaseIds.add(review.id);

    restrictedSaleIds.add(review.saleId);
  }

  return {
    requiresOwnerReview: pendingCaseIds.size > 0,

    pendingCaseIds: [...pendingCaseIds].sort((a, b) => a - b),

    restrictedSaleIds: [...restrictedSaleIds].sort((a, b) => a - b),
  };
}

// Check whether a specific historical sale
// is restricted by an administrative review.

export function isLoyaltyHistoricalSaleRestricted(
  restrictions: LoyaltyHistoricalReviewRestrictions,
  saleId: number,
): boolean {
  if (!isValidId(saleId)) {
    throw new Error("LOYALTY_INVALID_HISTORICAL_REVIEW_SALE_ID");
  }

  return restrictions.restrictedSaleIds.includes(saleId);
}
