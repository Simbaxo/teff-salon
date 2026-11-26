import type {
  Prisma,
  LoyaltyReward,
  LoyaltyRedemption,
} from "@/generated/prisma/client";

import {
  loadLoyaltyRewardForRedemption,
  loadEffectiveRewardRedemption,
  getLoyaltyRedemptionKey,
} from "./redemption-repository";

import { validatePreparedLoyaltyRedemption } from "./redemption-persistence";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRewardConsumptionInput = {
  redemptionId: number;
  memberId: number;
  customerId: number;
  rewardId: number;
};

export type LoyaltyRewardConsumptionResult = {
  reward: LoyaltyReward;
  redemption: LoyaltyRedemption;
  duplicate: boolean;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

// Consume a reward using its persisted redemption.
//
// Required preconditions:
// - Program and membership locks are held.
// - Customer identity and staff authorization are verified.
// - Redemption was validated against trusted sale data.
// - Redemption and consumption occur in the same transaction.
//
// This service does not independently commit transactions.
export async function consumeLoyaltyReward(
  tx: Prisma.TransactionClient,
  input: LoyaltyRewardConsumptionInput,
): Promise<LoyaltyRewardConsumptionResult> {
  const { redemptionId, memberId, customerId, rewardId } = input;

  if (
    !isValidId(redemptionId) ||
    !isValidId(memberId) ||
    !isValidId(customerId) ||
    !isValidId(rewardId)
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_CONSUMPTION_IDENTITY");
  }

  // Verify the membership's customer identity.
  const member = await tx.loyaltyMember.findUnique({
    where: {
      id: memberId,
    },
    select: {
      id: true,
      customerId: true,
    },
  });

  if (!member || member.customerId !== customerId) {
    throw new Error("LOYALTY_REWARD_CONSUMPTION_MEMBER_MISMATCH");
  }

  // Load the persisted redemption record.
  const redemption = await tx.loyaltyRedemption.findUnique({
    where: {
      id: redemptionId,
    },
  });

  if (!redemption) {
    throw new Error("LOYALTY_REDEMPTION_NOT_FOUND");
  }

  if (redemption.memberId !== memberId || redemption.rewardId !== rewardId) {
    throw new Error("LOYALTY_REWARD_CONSUMPTION_REDEMPTION_MISMATCH");
  }

  // Reversed or review-required redemptions
  // cannot authorize automatic reward consumption.
  if (
    redemption.status !== "COMPLETED" ||
    redemption.reversedAt !== null ||
    redemption.reversalReason !== null ||
    redemption.reviewReason !== null
  ) {
    throw new Error("LOYALTY_REDEMPTION_NOT_COMPLETED");
  }

  if (
    redemption.idempotencyKey !== getLoyaltyRedemptionKey(redemption.saleId)
  ) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_IDEMPOTENCY_KEY");
  }

  // Load the original reward and its immutable terms.
  const reward = await loadLoyaltyRewardForRedemption(tx, rewardId, memberId);

  if (!reward) {
    throw new Error("LOYALTY_REWARD_NOT_FOUND");
  }

  // Independently verify the persisted financial snapshot.
  validatePreparedLoyaltyRedemption(
    {
      saleId: redemption.saleId,
      recordedByUserId: redemption.recordedByUserId,
      redeemedAt: redemption.redeemedAt,

      preview: {
        memberId,
        customerId,
        rewardId,
        rewardType: reward.type,

        eligibleSubtotal: redemption.eligibleSubtotal,

        discountPercent: redemption.discountPercent,

        maximumDiscount: redemption.maximumDiscount,

        minimumPurchase: redemption.minimumPurchase,

        discountAmount: redemption.discountAmount,

        finalEligibleAmount: redemption.finalEligibleAmount,

        protectedCommissionBaseAmount: redemption.protectedCommissionBaseAmount,

        rewardExpiresAt: redemption.rewardExpiresAt,

        redemptionDate: redemption.redemptionDate,

        programVersion: redemption.programVersion,

        rewardProgramVersion: reward.programVersion,
      },
    },
    reward,
  );

  // Confirm this is the reward's only effective redemption.
  const effectiveRedemption = await loadEffectiveRewardRedemption(
    tx,
    rewardId,
    memberId,
  );

  if (!effectiveRedemption || effectiveRedemption.id !== redemption.id) {
    throw new Error("LOYALTY_REWARD_REDEMPTION_CONFLICT");
  }

  // An identical retry may return the already
  // consumed reward without modifying its state.
  if (reward.status === "REDEEMED") {
    if (
      reward.redeemedAt === null ||
      reward.redeemedAt.getTime() !== redemption.redeemedAt.getTime() ||
      reward.expiredAt !== null ||
      reward.revokedAt !== null
    ) {
      throw new Error("LOYALTY_INCONSISTENT_REDEEMED_REWARD");
    }

    return {
      reward,
      redemption,
      duplicate: true,
    };
  }

  // Only an available reward can be consumed.
  if (
    reward.status !== "AVAILABLE" ||
    reward.redeemedAt !== null ||
    reward.expiredAt !== null ||
    reward.revokedAt !== null
  ) {
    throw new Error("LOYALTY_REWARD_NOT_AVAILABLE");
  }

  // Conditional update protects against
  // unexpected reward lifecycle changes.
  const updated = await tx.loyaltyReward.updateMany({
    where: {
      id: rewardId,
      memberId,
      status: "AVAILABLE",

      redeemedAt: null,
      expiredAt: null,
      revokedAt: null,

      issuedAt: {
        lte: redemption.redeemedAt,
      },

      expiresAt: {
        gt: redemption.redeemedAt,
      },
    },

    data: {
      status: "REDEEMED",
      redeemedAt: redemption.redeemedAt,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_REWARD_CONSUMPTION_CONFLICT");
  }

  // Reload and verify the final persisted state.
  const consumedReward = await loadLoyaltyRewardForRedemption(
    tx,
    rewardId,
    memberId,
  );

  if (
    !consumedReward ||
    consumedReward.status !== "REDEEMED" ||
    consumedReward.redeemedAt === null ||
    consumedReward.redeemedAt.getTime() !== redemption.redeemedAt.getTime() ||
    consumedReward.expiredAt !== null ||
    consumedReward.revokedAt !== null
  ) {
    throw new Error("LOYALTY_REWARD_CONSUMPTION_VERIFICATION_FAILED");
  }

  return {
    reward: consumedReward,
    redemption,
    duplicate: false,
  };
}
