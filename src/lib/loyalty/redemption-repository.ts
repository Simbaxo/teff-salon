import type {
  Prisma,
  LoyaltyRedemption,
  LoyaltyReward,
} from "@/generated/prisma/client";

import { isValidLoyaltyCalendarDate } from "./dates";

const MAX_DATABASE_INTEGER = 2_147_483_647;

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

// Reversed redemptions no longer occupy the
// daily allowance or prevent reward restoration.
export const EFFECTIVE_REDEMPTION_STATUSES = [
  "COMPLETED",
  "REQUIRES_REVIEW",
] as const;

export type LoyaltyRedemptionLookupInput = {
  memberId: number;
  saleId: number;
  redemptionDate: string;
};

export type LoyaltyRedemptionLookupState = {
  existingSaleRedemption: LoyaltyRedemption | null;
  existingDailyRedemption: LoyaltyRedemption | null;
  alreadyRedeemedSale: boolean;
  alreadyRedeemedRewardForDay: boolean;
};

// One redemption record per sale, including
// previously reversed redemptions.
export function getLoyaltyRedemptionKey(saleId: number): string {
  if (!isValidId(saleId)) {
    throw new Error("LOYALTY_INVALID_SALE_ID");
  }

  return `loyalty-redemption:checkout:${saleId}`;
}

// Load all relevant redemption restrictions.
//
// The caller must already hold the program
// and membership transaction locks.
export async function loadLoyaltyRedemptionState(
  tx: Prisma.TransactionClient,
  input: LoyaltyRedemptionLookupInput,
): Promise<LoyaltyRedemptionLookupState> {
  const { memberId, saleId, redemptionDate } = input;

  if (!isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_MEMBER_ID");
  }

  if (!isValidId(saleId)) {
    throw new Error("LOYALTY_INVALID_SALE_ID");
  }

  if (!isValidLoyaltyCalendarDate(redemptionDate)) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_DATE");
  }

  // The sale ID remains reserved regardless
  // of the original redemption's current status.
  const existingSaleRedemption = await tx.loyaltyRedemption.findUnique({
    where: {
      saleId,
    },
  });

  if (existingSaleRedemption && existingSaleRedemption.memberId !== memberId) {
    throw new Error("LOYALTY_REDEMPTION_MEMBER_MISMATCH");
  }

  const dailyRedemptions = await tx.loyaltyRedemption.findMany({
    where: {
      memberId,
      redemptionDate,
      status: {
        in: [...EFFECTIVE_REDEMPTION_STATUSES],
      },
    },
    orderBy: {
      id: "asc",
    },
    take: 2,
  });

  if (dailyRedemptions.length > 1) {
    throw new Error("LOYALTY_INCONSISTENT_DAILY_REDEMPTIONS");
  }

  const existingDailyRedemption = dailyRedemptions[0] ?? null;

  return {
    existingSaleRedemption,
    existingDailyRedemption,

    alreadyRedeemedSale: existingSaleRedemption !== null,

    alreadyRedeemedRewardForDay: existingDailyRedemption !== null,
  };
}

// Find any effective redemption of an individual
// reward, regardless of the redemption date.
//
// A restored reward may have reversed historical
// redemptions but cannot have an effective one.
export async function loadEffectiveRewardRedemption(
  tx: Prisma.TransactionClient,
  rewardId: number,
  memberId: number,
): Promise<LoyaltyRedemption | null> {
  if (!isValidId(rewardId)) {
    throw new Error("LOYALTY_INVALID_REWARD_ID");
  }

  if (!isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_MEMBER_ID");
  }

  const redemptions = await tx.loyaltyRedemption.findMany({
    where: {
      rewardId,
      status: {
        in: [...EFFECTIVE_REDEMPTION_STATUSES],
      },
    },
    orderBy: {
      id: "asc",
    },
    take: 2,
  });

  if (redemptions.length > 1) {
    throw new Error("LOYALTY_INCONSISTENT_REWARD_REDEMPTIONS");
  }

  const redemption = redemptions[0] ?? null;

  if (redemption && redemption.memberId !== memberId) {
    throw new Error("LOYALTY_REDEMPTION_MEMBER_MISMATCH");
  }

  return redemption;
}

// Load an individual reward belonging to
// the protected membership.
//
// Return all lifecycle statuses so the eligibility
// engine can provide the appropriate rejection.
export async function loadLoyaltyRewardForRedemption(
  tx: Prisma.TransactionClient,
  rewardId: number,
  memberId: number,
): Promise<LoyaltyReward | null> {
  if (!isValidId(rewardId)) {
    throw new Error("LOYALTY_INVALID_REWARD_ID");
  }

  if (!isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_MEMBER_ID");
  }

  return tx.loyaltyReward.findUnique({
    where: {
      id_memberId: {
        id: rewardId,
        memberId,
      },
    },
  });
}

// Load available reward candidates.
//
// The eligibility engine will independently
// validate expiration, purchase minimums,
// financial terms and commission policies.
export async function loadAvailableLoyaltyRewards(
  tx: Prisma.TransactionClient,
  memberId: number,
  now: Date,
): Promise<LoyaltyReward[]> {
  if (!isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_MEMBER_ID");
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_TIMESTAMP");
  }

  return tx.loyaltyReward.findMany({
    where: {
      memberId,
      status: "AVAILABLE",
      issuedAt: {
        lte: now,
      },
      expiresAt: {
        gt: now,
      },
      redeemedAt: null,
      expiredAt: null,
      revokedAt: null,
    },
    orderBy: [
      {
        earnedAt: "asc",
      },
      {
        id: "asc",
      },
    ],
  });
}
