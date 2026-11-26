import type { Prisma, LoyaltyReward } from "@/generated/prisma/client";

import { appendLoyaltyAudit } from "./audit-repository";

import {
  validatePreparedLoyaltyReward,
  isSameLoyaltyRewardIssue,
} from "./reward-repository";

import type { LoyaltyRewardIssue } from "./reward-issuance";

export type LoyaltyStampConsumptionInput = {
  reward: LoyaltyReward;
  issue: LoyaltyRewardIssue;
  consumedAt: Date;
  actorUserId?: number | null;
};

export type LoyaltyStampConsumptionResult = {
  rewardId: number;
  memberId: number;
  consumedStampIds: number[];
  consumedCount: number;
};

const MAX_DATABASE_INTEGER = 2_147_483_647;

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Consume the selected stamps for a newly issued reward.
//
// Required preconditions:
// - Caller holds the program and membership locks.
// - Reward was created in this same transaction.
// - Reward issuance was authorized by the core engine.
// - The caller must roll back the entire transaction
//   if any validation, update or audit operation fails.
//
// Never invoke this service independently from
// milestone reward issuance.
export async function consumeLoyaltyRewardStamps(
  tx: Prisma.TransactionClient,
  input: LoyaltyStampConsumptionInput,
): Promise<LoyaltyStampConsumptionResult> {
  const { reward, issue, consumedAt, actorUserId } = input;

  validatePreparedLoyaltyReward(issue);

  if (!isValidId(reward.id)) {
    throw new Error("LOYALTY_INVALID_REWARD_ID");
  }

  if (actorUserId != null && !isValidId(actorUserId)) {
    throw new Error("LOYALTY_INVALID_ACTOR_ID");
  }

  if (issue.type !== "VISIT_MILESTONE" || reward.type !== "VISIT_MILESTONE") {
    throw new Error("LOYALTY_REWARD_DOES_NOT_REQUIRE_STAMPS");
  }

  if (
    reward.status !== "AVAILABLE" ||
    reward.redeemedAt !== null ||
    reward.expiredAt !== null ||
    reward.revokedAt !== null
  ) {
    throw new Error("LOYALTY_REWARD_NOT_AVAILABLE_FOR_CONSUMPTION");
  }

  if (!isSameLoyaltyRewardIssue(reward, issue)) {
    throw new Error("LOYALTY_REWARD_ISSUE_MISMATCH");
  }

  if (
    !isValidDate(consumedAt) ||
    consumedAt < reward.issuedAt ||
    consumedAt >= reward.expiresAt
  ) {
    throw new Error("LOYALTY_INVALID_STAMP_CONSUMPTION_TIME");
  }

  const stampIds = [...issue.stampIds].sort((a, b) => a - b);

  // Verify the persisted reward, rather than
  // relying exclusively on the supplied object.
  const storedReward = await tx.loyaltyReward.findUnique({
    where: {
      id: reward.id,
    },
  });

  if (
    !storedReward ||
    storedReward.status !== "AVAILABLE" ||
    storedReward.redeemedAt !== null ||
    storedReward.expiredAt !== null ||
    storedReward.revokedAt !== null ||
    !isSameLoyaltyRewardIssue(storedReward, issue)
  ) {
    throw new Error("LOYALTY_PERSISTED_REWARD_MISMATCH");
  }

  // A newly issued reward must not already
  // have stamps associated with it.
  const existingLinkedCount = await tx.loyaltyStamp.count({
    where: {
      rewardId: reward.id,
    },
  });

  if (existingLinkedCount !== 0) {
    throw new Error("LOYALTY_REWARD_ALREADY_HAS_STAMPS");
  }

  // Load the exact stamps selected by
  // the reward issuance engine.
  const stamps = await tx.loyaltyStamp.findMany({
    where: {
      id: {
        in: stampIds,
      },
      memberId: reward.memberId,
    },
    orderBy: {
      id: "asc",
    },
  });

  if (stamps.length !== stampIds.length) {
    throw new Error("LOYALTY_REWARD_STAMPS_NOT_FOUND");
  }

  // Validate every stamp before making
  // any balance modifications.
  const visitDates = new Set<string>();

  for (let index = 0; index < stamps.length; index++) {
    const stamp = stamps[index];

    if (stamp.id !== stampIds[index] || stamp.memberId !== reward.memberId) {
      throw new Error("LOYALTY_REWARD_STAMP_OWNERSHIP_MISMATCH");
    }

    if (
      stamp.status !== "AVAILABLE" ||
      stamp.rewardId !== null ||
      stamp.consumedAt !== null ||
      stamp.expiredAt !== null ||
      stamp.reversedAt !== null
    ) {
      throw new Error("LOYALTY_STAMP_NOT_AVAILABLE");
    }

    if (
      !isValidDate(stamp.earnedAt) ||
      !isValidDate(stamp.issuedAt) ||
      stamp.earnedAt > stamp.issuedAt ||
      stamp.earnedAt > reward.earnedAt ||
      stamp.issuedAt > consumedAt
    ) {
      throw new Error("LOYALTY_INVALID_CONSUMED_STAMP_TIMESTAMP");
    }

    if (visitDates.has(stamp.visitDate)) {
      throw new Error("LOYALTY_DUPLICATE_REWARD_VISIT_DATE");
    }

    visitDates.add(stamp.visitDate);
  }

  // Consume the complete selected stamp set.
  // Conditional updates protect against
  // unexpected lifecycle changes.
  const updated = await tx.loyaltyStamp.updateMany({
    where: {
      id: {
        in: stampIds,
      },
      memberId: reward.memberId,
      status: "AVAILABLE",
      rewardId: null,
      consumedAt: null,
      expiredAt: null,
      reversedAt: null,
    },

    data: {
      status: "CONSUMED",
      rewardId: reward.id,
      consumedAt,
    },
  });

  if (updated.count !== issue.requiredStamps) {
    throw new Error("LOYALTY_STAMP_CONSUMPTION_CONFLICT");
  }

  // Every consumed stamp receives its own
  // permanent audit event.
  for (const stamp of stamps) {
    const audit = await appendLoyaltyAudit(tx, {
      memberId: reward.memberId,

      action: "STAMP_CONSUMED",

      actorUserId: actorUserId ?? null,

      entityType: "LoyaltyStamp",
      entityId: stamp.id,

      description: "Sello utilizado para desbloquear una recompensa.",

      previousState: {
        status: "AVAILABLE",
        rewardId: null,
      },

      newState: {
        status: "CONSUMED",
        rewardId: reward.id,
        consumedAt: consumedAt.toISOString(),
      },

      metadata: {
        rewardId: reward.id,
        stampProgramVersion: stamp.programVersion,
        rewardProgramVersion: reward.programVersion,
      },

      programVersion: reward.programVersion,

      idempotencyKey: `loyalty-audit:stamp-consumed:${reward.id}:${stamp.id}`,
    });

    if (audit.duplicate) {
      throw new Error("LOYALTY_STAMP_CONSUMPTION_AUDIT_CONFLICT");
    }
  }

  // Confirm that the persisted reward is
  // linked to exactly its required stamp count.
  const finalLinkedCount = await tx.loyaltyStamp.count({
    where: {
      rewardId: reward.id,
      memberId: reward.memberId,
      status: "CONSUMED",
    },
  });

  if (finalLinkedCount !== issue.requiredStamps) {
    throw new Error("LOYALTY_REWARD_STAMP_COUNT_MISMATCH");
  }

  return {
    rewardId: reward.id,
    memberId: reward.memberId,
    consumedStampIds: stampIds,
    consumedCount: updated.count,
  };
}
