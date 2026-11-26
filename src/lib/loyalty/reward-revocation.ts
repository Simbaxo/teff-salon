import type { Prisma, LoyaltyReward } from "@/generated/prisma/client";

import { appendLoyaltyAudit } from "./audit-repository";

import {
  loadLoyaltyRewardForRedemption,
  loadEffectiveRewardRedemption,
} from "./redemption-repository";

import { validateLoyaltyDiscountTerms } from "./discounts";

import { isValidLoyaltyCommissionPolicy } from "./commission-policy";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRewardRevocationInput = {
  memberId: number;
  rewardId: number;
  reversedStampId: number;

  reason: string;
  actorUserId: number;

  programVersion: number;
  now: Date;
};

export type LoyaltyRewardRevocationResult = {
  status:
    | "REVOKED"
    | "ALREADY_REVOKED"
    | "ALREADY_EXPIRED"
    | "REQUIRES_OWNER_REVIEW";

  reward: LoyaltyReward;

  stampRecoveryRequired: boolean;
  requiresOwnerReview: boolean;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function validateInput(input: LoyaltyRewardRevocationInput): void {
  if (
    !isValidId(input.memberId) ||
    !isValidId(input.rewardId) ||
    !isValidId(input.reversedStampId)
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_REVOCATION_IDENTITY");
  }

  if (!isValidId(input.actorUserId)) {
    throw new Error("LOYALTY_INVALID_ACTOR_ID");
  }

  if (!isValidId(input.programVersion)) {
    throw new Error("LOYALTY_INVALID_PROGRAM_VERSION");
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 500
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_REVOCATION_REASON");
  }

  if (!isValidDate(input.now)) {
    throw new Error("LOYALTY_INVALID_REWARD_REVOCATION_TIMESTAMP");
  }
}

export function getLoyaltyRewardRevocationAuditKey(rewardId: number): string {
  if (!isValidId(rewardId)) {
    throw new Error("LOYALTY_INVALID_REWARD_ID");
  }

  return `loyalty-audit:reward-revoked:${rewardId}`;
}

// Revoke an unused milestone reward after one
// of its original qualifying stamps is reversed.
//
// Required preconditions:
// - Program and membership locks are held.
// - Sale correction has been authorized.
// - The invalidated stamp has already been reversed.
// - Remaining valid stamps must be evaluated before
//   the surrounding transaction commits.
// - Any failure must roll back the entire correction.
//
// This service does not independently commit.
export async function revokeLoyaltyEarnedReward(
  tx: Prisma.TransactionClient,
  input: LoyaltyRewardRevocationInput,
): Promise<LoyaltyRewardRevocationResult> {
  validateInput(input);

  const {
    memberId,
    rewardId,
    reversedStampId,
    actorUserId,
    programVersion,
    now,
  } = input;

  const reason = input.reason.trim();

  // Load the persisted reward.
  const reward = await loadLoyaltyRewardForRedemption(tx, rewardId, memberId);

  if (!reward) {
    throw new Error("LOYALTY_REWARD_NOT_FOUND");
  }

  if (reward.id !== rewardId || reward.memberId !== memberId) {
    throw new Error("LOYALTY_REWARD_REVOCATION_OWNERSHIP_MISMATCH");
  }

  // Only milestone rewards are generated
  // through stamp accumulation.
  if (reward.type !== "VISIT_MILESTONE" || !isValidId(reward.requiredStamps)) {
    throw new Error("LOYALTY_INVALID_EARNED_REWARD");
  }

  if (
    !validateLoyaltyDiscountTerms(reward) ||
    !isValidLoyaltyCommissionPolicy(
      reward.type,
      reward.protectTechnicianCommissions,
    ) ||
    !isValidId(reward.programVersion)
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_TERMS");
  }

  if (
    !isValidDate(reward.earnedAt) ||
    !isValidDate(reward.issuedAt) ||
    !isValidDate(reward.expiresAt) ||
    reward.earnedAt > reward.issuedAt ||
    reward.expiresAt <= reward.issuedAt ||
    now < reward.issuedAt
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_REVOCATION_TIMESTAMP");
  }

  // Verify the stamp that invalidated the reward.
  const reversedStamp = await tx.loyaltyStamp.findUnique({
    where: {
      id_memberId: {
        id: reversedStampId,
        memberId,
      },
    },
  });

  if (
    !reversedStamp ||
    reversedStamp.id !== reversedStampId ||
    reversedStamp.memberId !== memberId ||
    reversedStamp.rewardId !== rewardId
  ) {
    throw new Error("LOYALTY_REWARD_REVOCATION_STAMP_MISMATCH");
  }

  if (
    reversedStamp.status !== "REVERSED" ||
    reversedStamp.reversedAt === null ||
    !isValidDate(reversedStamp.reversedAt) ||
    reversedStamp.consumedAt === null ||
    !isValidDate(reversedStamp.consumedAt) ||
    reversedStamp.expiredAt !== null ||
    reversedStamp.consumedAt < reward.issuedAt ||
    reversedStamp.consumedAt >= reward.expiresAt ||
    reversedStamp.reversedAt < reversedStamp.consumedAt ||
    reversedStamp.reversedAt > now ||
    !reversedStamp.reason?.trim()
  ) {
    throw new Error("LOYALTY_REWARD_REVOCATION_STAMP_NOT_REVERSED");
  }

  // Verify stored lifecycle timestamps.
  for (const timestamp of [
    reward.redeemedAt,
    reward.expiredAt,
    reward.revokedAt,
  ]) {
    if (
      timestamp !== null &&
      (!isValidDate(timestamp) ||
        timestamp < reward.issuedAt ||
        timestamp > now)
    ) {
      throw new Error("LOYALTY_INCONSISTENT_REWARD_TIMESTAMPS");
    }
  }

  // Repeated requests must not overwrite
  // an existing reward revocation.
  if (reward.status === "REVOKED") {
    if (
      reward.revokedAt === null ||
      reward.redeemedAt !== null ||
      reward.expiredAt !== null ||
      !reward.reason?.trim()
    ) {
      throw new Error("LOYALTY_INCONSISTENT_REVOKED_REWARD");
    }

    const effectiveRedemption = await loadEffectiveRewardRedemption(
      tx,
      rewardId,
      memberId,
    );

    if (effectiveRedemption) {
      throw new Error("LOYALTY_REVOKED_REWARD_HAS_REDEMPTION");
    }

    return {
      status: "ALREADY_REVOKED",
      reward,
      stampRecoveryRequired: false,
      requiresOwnerReview: false,
    };
  }

  // Do not automatically reactivate expired
  // rewards or their consumed stamp balances.
  if (reward.status === "EXPIRED") {
    if (
      reward.expiredAt === null ||
      reward.redeemedAt !== null ||
      reward.revokedAt !== null ||
      reward.expiredAt < reward.expiresAt
    ) {
      throw new Error("LOYALTY_INCONSISTENT_EXPIRED_REWARD");
    }

    const effectiveRedemption = await loadEffectiveRewardRedemption(
      tx,
      rewardId,
      memberId,
    );

    if (effectiveRedemption) {
      throw new Error("LOYALTY_EXPIRED_REWARD_HAS_REDEMPTION");
    }

    return {
      status: "ALREADY_EXPIRED",
      reward,
      stampRecoveryRequired: false,
      requiresOwnerReview: false,
    };
  }

  // A redeemed reward must be reviewed rather
  // than automatically revoked.
  if (reward.status === "REDEEMED") {
    if (
      reward.redeemedAt === null ||
      reward.expiredAt !== null ||
      reward.revokedAt !== null
    ) {
      throw new Error("LOYALTY_INCONSISTENT_REDEEMED_REWARD");
    }

    return {
      status: "REQUIRES_OWNER_REVIEW",
      reward,
      stampRecoveryRequired: false,
      requiresOwnerReview: true,
    };
  }

  if (
    reward.status !== "AVAILABLE" ||
    reward.redeemedAt !== null ||
    reward.expiredAt !== null ||
    reward.revokedAt !== null
  ) {
    throw new Error("LOYALTY_INCONSISTENT_AVAILABLE_REWARD");
  }

  // An AVAILABLE reward must not have
  // an effective redemption record.
  const effectiveRedemption = await loadEffectiveRewardRedemption(
    tx,
    rewardId,
    memberId,
  );

  if (effectiveRedemption) {
    throw new Error("LOYALTY_AVAILABLE_REWARD_ALREADY_REDEEMED");
  }

  // Do not recover consumed stamp balances
  // from a reward past its original expiration,
  // even if its stored status is still AVAILABLE.
  if (now >= reward.expiresAt) {
    return {
      status: "REQUIRES_OWNER_REVIEW",
      reward,
      stampRecoveryRequired: false,
      requiresOwnerReview: true,
    };
  }

  // Change lifecycle fields only.
  const updated = await tx.loyaltyReward.updateMany({
    where: {
      id: rewardId,
      memberId,
      type: "VISIT_MILESTONE",

      status: "AVAILABLE",

      redeemedAt: null,
      expiredAt: null,
      revokedAt: null,

      expiresAt: {
        gt: now,
      },
    },

    data: {
      status: "REVOKED",
      revokedAt: now,
      reason,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_REWARD_REVOCATION_CONFLICT");
  }

  // Reload and verify the final reward state.
  const revokedReward = await loadLoyaltyRewardForRedemption(
    tx,
    rewardId,
    memberId,
  );

  if (
    !revokedReward ||
    revokedReward.status !== "REVOKED" ||
    revokedReward.revokedAt === null ||
    revokedReward.revokedAt.getTime() !== now.getTime() ||
    revokedReward.reason !== reason ||
    revokedReward.redeemedAt !== null ||
    revokedReward.expiredAt !== null ||
    revokedReward.expiresAt.getTime() !== reward.expiresAt.getTime() ||
    revokedReward.discountPercent !== reward.discountPercent ||
    revokedReward.maximumDiscount !== reward.maximumDiscount ||
    revokedReward.minimumPurchase !== reward.minimumPurchase ||
    revokedReward.protectTechnicianCommissions !==
      reward.protectTechnicianCommissions ||
    revokedReward.requiredStamps !== reward.requiredStamps ||
    revokedReward.programVersion !== reward.programVersion
  ) {
    throw new Error("LOYALTY_REWARD_REVOCATION_VERIFICATION_FAILED");
  }

  // Record the original reward terms and
  // the reason for its invalidation.
  const audit = await appendLoyaltyAudit(tx, {
    memberId,

    action: "REWARD_REVOKED",

    actorUserId,

    entityType: "LoyaltyReward",
    entityId: rewardId,

    description: "Recompensa revocada por invalidación de un sello.",

    reason,

    previousState: {
      status: "AVAILABLE",

      discountPercent: reward.discountPercent,

      maximumDiscount: reward.maximumDiscount,

      minimumPurchase: reward.minimumPurchase,

      protectTechnicianCommissions: reward.protectTechnicianCommissions,

      requiredStamps: reward.requiredStamps,

      expiresAt: reward.expiresAt.toISOString(),

      revokedAt: null,
    },

    newState: {
      status: "REVOKED",

      revokedAt: now.toISOString(),

      stampRecoveryRequired: true,
    },

    metadata: {
      rewardId,

      reversedStampId,

      originalProgramVersion: reward.programVersion,
    },

    programVersion,

    idempotencyKey: getLoyaltyRewardRevocationAuditKey(rewardId),
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_REWARD_REVOCATION_AUDIT_CONFLICT");
  }

  return {
    status: "REVOKED",
    reward: revokedReward,
    stampRecoveryRequired: true,
    requiresOwnerReview: false,
  };
}
