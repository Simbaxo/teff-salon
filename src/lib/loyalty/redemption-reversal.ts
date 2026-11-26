import type {
  Prisma,
  LoyaltyRedemption,
  LoyaltyReward,
} from "@/generated/prisma/client";

import { appendLoyaltyAudit } from "./audit-repository";

import {
  getLoyaltyRedemptionKey,
  loadLoyaltyRewardForRedemption,
  loadEffectiveRewardRedemption,
} from "./redemption-repository";

import { validatePreparedLoyaltyRedemption } from "./redemption-persistence";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRedemptionReversalInput = {
  memberId: number;
  saleId: number;

  correctedEligibleAmount: number;
  fullyRefunded: boolean;

  reason: string;
  actorUserId: number;

  programVersion: number;
  now: Date;
};

export type LoyaltyRedemptionReversalResult = {
  status:
    | "NOT_FOUND"
    | "REVERSED"
    | "ALREADY_REVERSED"
    | "REQUIRES_OWNER_REVIEW";

  redemption: LoyaltyRedemption | null;
  reward: LoyaltyReward | null;

  rewardRestorationRequired: boolean;
  requiresOwnerReview: boolean;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidMoney(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value >= 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function validateInput(input: LoyaltyRedemptionReversalInput): void {
  if (!isValidId(input.memberId) || !isValidId(input.saleId)) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_REVERSAL_IDENTITY");
  }

  if (!isValidId(input.actorUserId)) {
    throw new Error("LOYALTY_INVALID_ACTOR_ID");
  }

  if (!isValidId(input.programVersion)) {
    throw new Error("LOYALTY_INVALID_PROGRAM_VERSION");
  }

  if (
    !isValidMoney(input.correctedEligibleAmount) ||
    typeof input.fullyRefunded !== "boolean" ||
    (input.fullyRefunded && input.correctedEligibleAmount !== 0)
  ) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_REVERSAL_AMOUNT");
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 500
  ) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_REVERSAL_REASON");
  }

  if (!isValidDate(input.now)) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_REVERSAL_TIMESTAMP");
  }
}

export function getLoyaltyRedemptionReversalAuditKey(
  redemptionId: number,
): string {
  if (!isValidId(redemptionId)) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_ID");
  }

  return `loyalty-audit:redemption-reversed:${redemptionId}`;
}

// Reverse the original redemption following
// an authorized full refund.
//
// Required preconditions:
// - Program and membership locks are held.
// - Staff authorization has been verified.
// - Refund information is calculated server-side.
// - The complete sale correction has been evaluated.
// - Reward restoration eligibility has been checked.
// - Associated stamp, visit and reward changes
//   occur within the same surrounding transaction.
//
// This service never independently commits,
// modifies payroll or restores a reward.
export async function reverseLoyaltyRedemption(
  tx: Prisma.TransactionClient,
  input: LoyaltyRedemptionReversalInput,
): Promise<LoyaltyRedemptionReversalResult> {
  validateInput(input);

  const {
    memberId,
    saleId,
    correctedEligibleAmount,
    fullyRefunded,
    actorUserId,
    programVersion,
    now,
  } = input;

  const reason = input.reason.trim();

  const redemption = await tx.loyaltyRedemption.findUnique({
    where: {
      saleId,
    },
  });

  // Shared sales can contain loyalty activity
  // associated with different memberships.
  if (!redemption || redemption.memberId !== memberId) {
    return {
      status: "NOT_FOUND",

      redemption: null,
      reward: null,

      rewardRestorationRequired: false,
      requiresOwnerReview: false,
    };
  }

  if (
    !isValidId(redemption.id) ||
    !isValidId(redemption.rewardId) ||
    redemption.saleId !== saleId ||
    redemption.idempotencyKey !== getLoyaltyRedemptionKey(saleId)
  ) {
    throw new Error("LOYALTY_REDEMPTION_REVERSAL_IDENTITY_MISMATCH");
  }

  if (!isValidDate(redemption.redeemedAt) || now < redemption.redeemedAt) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_REVERSAL_TIMESTAMP");
  }

  const member = await tx.loyaltyMember.findUnique({
    where: {
      id: memberId,
    },

    select: {
      id: true,
      customerId: true,
    },
  });

  if (!member || member.id !== memberId || !isValidId(member.customerId)) {
    throw new Error("LOYALTY_REDEMPTION_REVERSAL_MEMBER_NOT_FOUND");
  }

  const reward = await loadLoyaltyRewardForRedemption(
    tx,
    redemption.rewardId,
    memberId,
  );

  if (
    !reward ||
    reward.id !== redemption.rewardId ||
    reward.memberId !== memberId
  ) {
    throw new Error("LOYALTY_REDEMPTION_REVERSAL_REWARD_NOT_FOUND");
  }

  // Automatic correction currently supports
  // welcome and milestone rewards only.
  if (reward.type !== "WELCOME" && reward.type !== "VISIT_MILESTONE") {
    throw new Error("LOYALTY_INVALID_REDEMPTION_REVERSAL_REWARD_TYPE");
  }

  // Validate the original immutable financial
  // snapshot using the existing redemption engine.
  const snapshot = {
    saleId: redemption.saleId,

    recordedByUserId: redemption.recordedByUserId,

    redeemedAt: redemption.redeemedAt,

    preview: {
      memberId,
      customerId: member.customerId,

      rewardId: reward.id,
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
  };

  validatePreparedLoyaltyRedemption(snapshot, reward);

  // A previously reversed redemption must never
  // be modified or restored automatically.
  if (redemption.status === "REVERSED") {
    if (
      redemption.reversedAt === null ||
      !isValidDate(redemption.reversedAt) ||
      redemption.reversedAt < redemption.redeemedAt ||
      redemption.reversedAt > now ||
      !redemption.reversalReason?.trim()
    ) {
      throw new Error("LOYALTY_INCONSISTENT_REVERSED_REDEMPTION");
    }

    return {
      status: "ALREADY_REVERSED",

      redemption,
      reward,

      rewardRestorationRequired: false,
      requiresOwnerReview: false,
    };
  }

  // Existing review requirements must be
  // resolved through the OWNER workflow.
  if (redemption.status === "REQUIRES_REVIEW") {
    if (
      !redemption.reviewReason?.trim() ||
      redemption.reversedAt !== null ||
      redemption.reversalReason !== null
    ) {
      throw new Error("LOYALTY_INCONSISTENT_REDEMPTION_REVIEW");
    }

    return {
      status: "REQUIRES_OWNER_REVIEW",

      redemption,
      reward,

      rewardRestorationRequired: false,
      requiresOwnerReview: true,
    };
  }

  if (
    redemption.status !== "COMPLETED" ||
    redemption.reversedAt !== null ||
    redemption.reversalReason !== null ||
    redemption.reviewReason !== null
  ) {
    throw new Error("LOYALTY_INCONSISTENT_COMPLETED_REDEMPTION");
  }

  // The associated reward must still correspond
  // to this exact effective redemption.
  if (
    reward.status !== "REDEEMED" ||
    reward.redeemedAt === null ||
    !isValidDate(reward.redeemedAt) ||
    reward.redeemedAt.getTime() !== redemption.redeemedAt.getTime() ||
    reward.expiredAt !== null ||
    reward.revokedAt !== null
  ) {
    throw new Error("LOYALTY_INCONSISTENT_REDEEMED_REWARD");
  }

  const effectiveRedemption = await loadEffectiveRewardRedemption(
    tx,
    reward.id,
    memberId,
  );

  if (!effectiveRedemption || effectiveRedemption.id !== redemption.id) {
    throw new Error("LOYALTY_REDEMPTION_REVERSAL_EFFECTIVE_MISMATCH");
  }

  // Partial refunds require financial reconciliation.
  // Never automatically release the redemption
  // allowance or restore the reward.
  if (!fullyRefunded) {
    return {
      status: "REQUIRES_OWNER_REVIEW",

      redemption,
      reward,

      rewardRestorationRequired: false,
      requiresOwnerReview: true,
    };
  }

  // Change lifecycle fields only.
  const updated = await tx.loyaltyRedemption.updateMany({
    where: {
      id: redemption.id,
      memberId,
      rewardId: reward.id,
      saleId,

      status: "COMPLETED",

      redeemedAt: redemption.redeemedAt,

      reversedAt: null,
      reversalReason: null,
      reviewReason: null,
    },

    data: {
      status: "REVERSED",

      reversedAt: now,
      reversalReason: reason,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_REDEMPTION_REVERSAL_CONFLICT");
  }

  const reversedRedemption = await tx.loyaltyRedemption.findUnique({
    where: {
      saleId,
    },
  });

  if (
    !reversedRedemption ||
    reversedRedemption.id !== redemption.id ||
    reversedRedemption.memberId !== memberId ||
    reversedRedemption.rewardId !== reward.id ||
    reversedRedemption.saleId !== saleId ||
    reversedRedemption.status !== "REVERSED" ||
    reversedRedemption.reversedAt === null ||
    reversedRedemption.reversedAt.getTime() !== now.getTime() ||
    reversedRedemption.reversalReason !== reason ||
    reversedRedemption.reviewReason !== null ||
    reversedRedemption.idempotencyKey !== redemption.idempotencyKey ||
    reversedRedemption.discountAmount !== redemption.discountAmount ||
    reversedRedemption.finalEligibleAmount !== redemption.finalEligibleAmount ||
    reversedRedemption.protectedCommissionBaseAmount !==
      redemption.protectedCommissionBaseAmount ||
    reversedRedemption.rewardExpiresAt.getTime() !==
      redemption.rewardExpiresAt.getTime() ||
    reversedRedemption.redeemedAt.getTime() !== redemption.redeemedAt.getTime()
  ) {
    throw new Error("LOYALTY_REDEMPTION_REVERSAL_VERIFICATION_FAILED");
  }

  // The reward's effective redemption must
  // have been released by the reversal.
  const remainingEffectiveRedemption = await loadEffectiveRewardRedemption(
    tx,
    reward.id,
    memberId,
  );

  if (remainingEffectiveRedemption) {
    throw new Error("LOYALTY_REDEMPTION_REVERSAL_INCOMPLETE");
  }

  const rewardWithinValidity = now < reward.expiresAt;

  // Preserve the original discount and commission
  // protection in the permanent reversal audit.
  const audit = await appendLoyaltyAudit(tx, {
    memberId,

    action: "REDEMPTION_REVERSED",

    actorUserId,

    entityType: "LoyaltyRedemption",
    entityId: redemption.id,

    description: "Redención reversada por reembolso total de la venta.",

    reason,

    previousState: {
      status: "COMPLETED",

      rewardId: reward.id,

      eligibleSubtotal: redemption.eligibleSubtotal,

      discountAmount: redemption.discountAmount,

      finalEligibleAmount: redemption.finalEligibleAmount,

      protectedCommissionBaseAmount: redemption.protectedCommissionBaseAmount,

      redeemedAt: redemption.redeemedAt.toISOString(),

      reversedAt: null,
    },

    newState: {
      status: "REVERSED",

      correctedEligibleAmount,

      fullyRefunded,

      reversedAt: now.toISOString(),

      rewardWithinValidity,
    },

    metadata: {
      saleId,

      rewardId: reward.id,
      rewardType: reward.type,

      originalRecordedByUserId: redemption.recordedByUserId,

      originalProgramVersion: redemption.programVersion,

      originalRewardExpiresAt: redemption.rewardExpiresAt.toISOString(),
    },

    programVersion,

    idempotencyKey: getLoyaltyRedemptionReversalAuditKey(redemption.id),
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_REDEMPTION_REVERSAL_AUDIT_CONFLICT");
  }

  return {
    status: "REVERSED",

    redemption: reversedRedemption,
    reward,

    // The next service must resolve the reward
    // lifecycle, even when restoration is impossible
    // because the original expiration has passed.
    rewardRestorationRequired: true,

    requiresOwnerReview: false,
  };
}
