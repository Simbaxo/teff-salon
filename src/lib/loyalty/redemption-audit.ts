import type { Prisma, LoyaltyAuditLog } from "@/generated/prisma/client";

import { appendLoyaltyAudit } from "./audit-repository";

import {
  loadLoyaltyRewardForRedemption,
  loadEffectiveRewardRedemption,
  getLoyaltyRedemptionKey,
} from "./redemption-repository";

import { validatePreparedLoyaltyRedemption } from "./redemption-persistence";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRedemptionAuditInput = {
  redemptionId: number;
  memberId: number;
  customerId: number;
  rewardId: number;
};

export type LoyaltyRedemptionAuditResult = {
  record: LoyaltyAuditLog;
  duplicate: boolean;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

export function getLoyaltyRedemptionAuditKey(redemptionId: number): string {
  if (!isValidId(redemptionId)) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_ID");
  }

  return `loyalty-audit:reward-redeemed:${redemptionId}`;
}

// Record a successful reward redemption.
//
// Required preconditions:
// - Program and membership locks are held.
// - Customer identity and staff authorization are verified.
// - Redemption has been persisted.
// - Reward has been successfully consumed.
// - All operations belong to the same transaction.
//
// This service does not independently commit.
export async function recordLoyaltyRedemptionAudit(
  tx: Prisma.TransactionClient,
  input: LoyaltyRedemptionAuditInput,
): Promise<LoyaltyRedemptionAuditResult> {
  const { redemptionId, memberId, customerId, rewardId } = input;

  const idempotencyKey = getLoyaltyRedemptionAuditKey(redemptionId);

  if (!isValidId(memberId) || !isValidId(customerId) || !isValidId(rewardId)) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_AUDIT_IDENTITY");
  }

  // Verify customer ownership.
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
    throw new Error("LOYALTY_REDEMPTION_AUDIT_MEMBER_MISMATCH");
  }

  // Load the original persisted redemption.
  const redemption = await tx.loyaltyRedemption.findUnique({
    where: {
      id: redemptionId,
    },
  });

  if (!redemption) {
    throw new Error("LOYALTY_REDEMPTION_NOT_FOUND");
  }

  if (redemption.memberId !== memberId || redemption.rewardId !== rewardId) {
    throw new Error("LOYALTY_REDEMPTION_AUDIT_IDENTITY_MISMATCH");
  }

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

  // Load the consumed reward.
  const reward = await loadLoyaltyRewardForRedemption(tx, rewardId, memberId);

  if (!reward) {
    throw new Error("LOYALTY_REWARD_NOT_FOUND");
  }

  if (
    reward.status !== "REDEEMED" ||
    reward.redeemedAt === null ||
    reward.redeemedAt.getTime() !== redemption.redeemedAt.getTime() ||
    reward.expiredAt !== null ||
    reward.revokedAt !== null
  ) {
    throw new Error("LOYALTY_REDEMPTION_AUDIT_REWARD_NOT_CONSUMED");
  }

  // Verify that the persisted financial snapshot
  // matches the immutable reward terms.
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

  // Confirm that this is the only effective
  // redemption associated with the reward.
  const effectiveRedemption = await loadEffectiveRewardRedemption(
    tx,
    rewardId,
    memberId,
  );

  if (!effectiveRedemption || effectiveRedemption.id !== redemptionId) {
    throw new Error("LOYALTY_REWARD_REDEMPTION_CONFLICT");
  }

  // Use persisted values so identical retries
  // produce identical audit snapshots.
  const audit = await appendLoyaltyAudit(tx, {
    memberId,

    action: "REWARD_REDEEMED",

    actorUserId: redemption.recordedByUserId,

    entityType: "LoyaltyReward",
    entityId: reward.id,

    description: "Recompensa redimida en TEFF Rewards.",

    previousState: {
      status: "AVAILABLE",
      redeemedAt: null,
    },

    newState: {
      status: "REDEEMED",

      redeemedAt: redemption.redeemedAt.toISOString(),

      rewardType: reward.type,

      eligibleSubtotal: redemption.eligibleSubtotal,

      discountPercent: redemption.discountPercent,

      maximumDiscount: redemption.maximumDiscount,

      minimumPurchase: redemption.minimumPurchase,

      discountAmount: redemption.discountAmount,

      finalEligibleAmount: redemption.finalEligibleAmount,

      protectedCommissionBaseAmount: redemption.protectedCommissionBaseAmount,

      protectTechnicianCommissions: reward.protectTechnicianCommissions,

      rewardExpiresAt: redemption.rewardExpiresAt.toISOString(),
    },

    metadata: {
      redemptionId: redemption.id,
      saleId: redemption.saleId,
      rewardId: reward.id,
      customerId,

      redemptionDate: redemption.redemptionDate,

      rewardProgramVersion: reward.programVersion,
    },

    programVersion: redemption.programVersion,

    idempotencyKey,
  });

  return {
    record: audit.record,
    duplicate: audit.duplicate,
  };
}
