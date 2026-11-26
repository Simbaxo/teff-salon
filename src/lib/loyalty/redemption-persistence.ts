import type {
  Prisma,
  LoyaltyRedemption,
  LoyaltyReward,
} from "@/generated/prisma/client";

import { calculateLoyaltyDiscount } from "./discounts";

import { isValidLoyaltyCommissionPolicy } from "./commission-policy";

import { getLoyaltyLocalDate } from "./dates";

import {
  getLoyaltyRedemptionKey,
  loadLoyaltyRedemptionState,
  loadEffectiveRewardRedemption,
  loadLoyaltyRewardForRedemption,
} from "./redemption-repository";

import type { LoyaltyRedemptionPreview } from "./reward-redemption";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRedemptionWriteInput = {
  saleId: number;
  recordedByUserId: number;

  // Server-generated eligibility result.
  preview: LoyaltyRedemptionPreview;

  redeemedAt: Date;
};

export type LoyaltyRedemptionWriteResult = {
  record: LoyaltyRedemption;
  duplicate: boolean;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Validate the proposed financial snapshot against
// the immutable terms of the original reward.
export function validatePreparedLoyaltyRedemption(
  input: LoyaltyRedemptionWriteInput,
  reward: LoyaltyReward,
): void {
  const { saleId, recordedByUserId, preview, redeemedAt } = input;

  getLoyaltyRedemptionKey(saleId);

  if (!isValidId(recordedByUserId)) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_ACTOR_ID");
  }

  if (
    !isValidId(preview.memberId) ||
    !isValidId(preview.customerId) ||
    !isValidId(preview.rewardId)
  ) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_IDENTITY");
  }

  if (
    !isValidId(preview.programVersion) ||
    !isValidId(preview.rewardProgramVersion)
  ) {
    throw new Error("LOYALTY_INVALID_PROGRAM_VERSION");
  }

  if (
    reward.id !== preview.rewardId ||
    reward.memberId !== preview.memberId ||
    reward.type !== preview.rewardType
  ) {
    throw new Error("LOYALTY_REDEMPTION_REWARD_MISMATCH");
  }

  if (
    reward.programVersion !== preview.rewardProgramVersion ||
    preview.programVersion < preview.rewardProgramVersion
  ) {
    throw new Error("LOYALTY_REDEMPTION_PROGRAM_VERSION_MISMATCH");
  }

  if (
    !isValidLoyaltyCommissionPolicy(
      reward.type,
      reward.protectTechnicianCommissions,
    )
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_COMMISSION_POLICY");
  }

  if (
    !isValidDate(redeemedAt) ||
    !isValidDate(reward.earnedAt) ||
    !isValidDate(reward.issuedAt) ||
    !isValidDate(reward.expiresAt) ||
    !isValidDate(preview.rewardExpiresAt)
  ) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_TIMESTAMPS");
  }

  if (
    reward.earnedAt > reward.issuedAt ||
    redeemedAt < reward.issuedAt ||
    redeemedAt >= reward.expiresAt
  ) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_TIMESTAMPS");
  }

  if (preview.redemptionDate !== getLoyaltyLocalDate(redeemedAt)) {
    throw new Error("LOYALTY_REDEMPTION_DATE_MISMATCH");
  }

  if (preview.rewardExpiresAt.getTime() !== reward.expiresAt.getTime()) {
    throw new Error("LOYALTY_REDEMPTION_EXPIRATION_MISMATCH");
  }

  // Recalculate every financial amount using
  // the stored reward, not the supplied preview.
  const calculation = calculateLoyaltyDiscount(
    preview.eligibleSubtotal,
    reward,
  );

  if (!calculation.success) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_FINANCIALS");
  }

  const expected = calculation.data;

  if (
    preview.eligibleSubtotal !== expected.eligibleSubtotal ||
    preview.discountPercent !== expected.discountPercent ||
    preview.maximumDiscount !== expected.maximumDiscount ||
    preview.minimumPurchase !== expected.minimumPurchase ||
    preview.discountAmount !== expected.discountAmount ||
    preview.finalEligibleAmount !== expected.finalEligibleAmount ||
    preview.protectedCommissionBaseAmount !==
      expected.protectedCommissionBaseAmount
  ) {
    throw new Error("LOYALTY_REDEMPTION_FINANCIAL_MISMATCH");
  }
}

// Compare immutable redemption snapshots.
//
// Mutable lifecycle fields are deliberately
// excluded because an existing redemption may
// have been reversed or flagged for review.
export function isSameLoyaltyRedemption(
  existing: LoyaltyRedemption,
  input: LoyaltyRedemptionWriteInput,
  reward: LoyaltyReward,
): boolean {
  validatePreparedLoyaltyRedemption(input, reward);

  const { preview } = input;

  return (
    existing.memberId === preview.memberId &&
    existing.rewardId === preview.rewardId &&
    existing.saleId === input.saleId &&
    existing.redemptionDate === preview.redemptionDate &&
    existing.eligibleSubtotal === preview.eligibleSubtotal &&
    existing.discountPercent === preview.discountPercent &&
    existing.maximumDiscount === preview.maximumDiscount &&
    existing.minimumPurchase === preview.minimumPurchase &&
    existing.discountAmount === preview.discountAmount &&
    existing.finalEligibleAmount === preview.finalEligibleAmount &&
    existing.protectedCommissionBaseAmount ===
      preview.protectedCommissionBaseAmount &&
    existing.programVersion === preview.programVersion &&
    existing.rewardExpiresAt.getTime() === preview.rewardExpiresAt.getTime() &&
    existing.recordedByUserId === input.recordedByUserId &&
    existing.redeemedAt.getTime() === input.redeemedAt.getTime() &&
    existing.idempotencyKey === getLoyaltyRedemptionKey(input.saleId)
  );
}

// Persist an immutable redemption snapshot.
//
// IMPORTANT:
// - Caller must hold program and membership locks.
// - Customer identity must already be verified.
// - Eligibility must be revalidated in this transaction.
// - Purchase amounts must come from trusted sale data.
// - The sale must exist in the same transaction.
// - Reward status and audit records must be updated
//   before the surrounding transaction commits.
//
// This repository does not open or commit transactions.
export async function persistLoyaltyRedemption(
  tx: Prisma.TransactionClient,
  input: LoyaltyRedemptionWriteInput,
): Promise<LoyaltyRedemptionWriteResult> {
  const { saleId, preview, recordedByUserId, redeemedAt } = input;

  const idempotencyKey = getLoyaltyRedemptionKey(saleId);

  if (!isValidId(recordedByUserId)) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_ACTOR_ID");
  }

  if (
    !isValidId(preview.memberId) ||
    !isValidId(preview.rewardId) ||
    !isValidId(preview.customerId)
  ) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_IDENTITY");
  }

  const reward = await loadLoyaltyRewardForRedemption(
    tx,
    preview.rewardId,
    preview.memberId,
  );

  if (!reward) {
    throw new Error("LOYALTY_REDEMPTION_REWARD_NOT_FOUND");
  }

  validatePreparedLoyaltyRedemption(input, reward);

  // Check the original sale before checking
  // the reward's mutable lifecycle status.
  const state = await loadLoyaltyRedemptionState(tx, {
    memberId: preview.memberId,
    saleId,
    redemptionDate: preview.redemptionDate,
  });

  if (state.existingSaleRedemption) {
    if (!isSameLoyaltyRedemption(state.existingSaleRedemption, input, reward)) {
      throw new Error("LOYALTY_REDEMPTION_IDEMPOTENCY_CONFLICT");
    }

    // Preserve the existing record and status.
    // Never restore a reversed redemption.
    return {
      record: state.existingSaleRedemption,
      duplicate: true,
    };
  }

  if (state.alreadyRedeemedRewardForDay) {
    throw new Error("LOYALTY_DAILY_REDEMPTION_LIMIT_REACHED");
  }

  if (
    reward.status !== "AVAILABLE" ||
    reward.redeemedAt !== null ||
    reward.expiredAt !== null ||
    reward.revokedAt !== null
  ) {
    throw new Error("LOYALTY_REWARD_NOT_AVAILABLE");
  }

  const effectiveRedemption = await loadEffectiveRewardRedemption(
    tx,
    reward.id,
    reward.memberId,
  );

  if (effectiveRedemption) {
    throw new Error("LOYALTY_REWARD_ALREADY_REDEEMED");
  }

  const record = await tx.loyaltyRedemption.create({
    data: {
      memberId: preview.memberId,
      rewardId: preview.rewardId,
      saleId,

      status: "COMPLETED",

      redemptionDate: preview.redemptionDate,

      eligibleSubtotal: preview.eligibleSubtotal,

      discountPercent: preview.discountPercent,

      maximumDiscount: preview.maximumDiscount,

      minimumPurchase: preview.minimumPurchase,

      discountAmount: preview.discountAmount,

      finalEligibleAmount: preview.finalEligibleAmount,

      protectedCommissionBaseAmount: preview.protectedCommissionBaseAmount,

      programVersion: preview.programVersion,

      rewardExpiresAt: preview.rewardExpiresAt,

      recordedByUserId,
      redeemedAt,

      idempotencyKey,
    },
  });

  return {
    record,
    duplicate: false,
  };
}
