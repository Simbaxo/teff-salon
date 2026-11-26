import type {
  Prisma,
  LoyaltyReward,
  LoyaltyStamp,
} from "@/generated/prisma/client";

import { prepareLoyaltyMilestoneReward } from "./reward-issuance";

import { persistLoyaltyReward } from "./reward-repository";

import { consumeLoyaltyRewardStamps } from "./stamp-consumption";

import { expireInactiveLoyaltyStamps } from "./stamp-expiration";

import { appendLoyaltyAudit } from "./audit-repository";

import {
  loadLoyaltyHistoricalReviewRestrictions,
} from "./historical-review-restrictions";

import { loadLoyaltyReviewRestrictions } from "./review-restrictions";

import { evaluateLoyaltyOperation } from "./program-permissions";

import { validateLoyaltyConfig } from "./validate-config";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyFailureReason,
} from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyMilestoneIssuanceInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  now: Date;
  actorUserId?: number | null;
};

export type LoyaltyIssuedMilestone = {
  reward: LoyaltyReward;
  consumedStampIds: number[];
};

export type LoyaltyMilestoneIssuanceResult = {
  memberId: number;

  status: "ISSUED" | "NO_REWARD" | "SKIPPED";

  reason: LoyaltyFailureReason | null;

  rewards: LoyaltyIssuedMilestone[];

  issuedRewardCount: number;
  consumedStampCount: number;

  expiredStampIds: number[];

  remainingAvailableStamps: number | null;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Issue all currently eligible milestone rewards.
//
// Required preconditions:
// - Caller holds program and membership locks.
// - Membership identity has been validated.
// - Member and configuration were loaded inside
//   the surrounding transaction.
// - Any new qualifying stamp has already been saved.
// - Membership activity reflects the latest visit.
//
// All reward creation, stamp consumption and audit
// operations must commit or roll back together.
//
// This service never creates an independent transaction.
export async function issueAvailableLoyaltyMilestones(
  tx: Prisma.TransactionClient,
  input: LoyaltyMilestoneIssuanceInput,
): Promise<LoyaltyMilestoneIssuanceResult> {
  const { program, member, now, actorUserId } = input;

  if (!isValidId(member.id) || !isValidId(member.customerId)) {
    throw new Error("LOYALTY_INVALID_MEMBER_ID");
  }

  if (!isValidDate(now)) {
    throw new Error("LOYALTY_INVALID_ISSUANCE_TIMESTAMP");
  }

  if (actorUserId != null && !isValidId(actorUserId)) {
    throw new Error("LOYALTY_INVALID_ACTOR_ID");
  }

  const result: LoyaltyMilestoneIssuanceResult = {
    memberId: member.id,

    status: "NO_REWARD",
    reason: null,

    rewards: [],

    issuedRewardCount: 0,
    consumedStampCount: 0,

    expiredStampIds: [],

    remainingAvailableStamps: null,
  };

  // Do not issue new rewards while the
  // program is in DRAFT or PAUSED mode.
  const permission = evaluateLoyaltyOperation(program.status, "ISSUE_REWARD");

  if (!permission.success) {
    result.status = "SKIPPED";
    result.reason = permission.reason;

    return result;
  }

  if (!validateLoyaltyConfig(program).valid) {
    throw new Error("LOYALTY_INVALID_PROGRAM_CONFIGURATION");
  }

  if (member.status !== "ACTIVE") {
    result.status = "SKIPPED";
    result.reason = "MEMBER_SUSPENDED";

    return result;
  }

  if (
    !program.launchedAt ||
    !isValidDate(program.launchedAt) ||
    program.launchedAt > now
  ) {
    throw new Error("LOYALTY_INVALID_PROGRAM_LIFECYCLE");
  }

  // Validate membership eligibility before
  // modifying any stamp balances.
  const memberEligibility = prepareLoyaltyMilestoneReward({
    program,
    member,
    stamps: [],
    now,
  });

  if (!memberEligibility.success) {
    if (memberEligibility.reason !== "INSUFFICIENT_STAMPS") {
      if (
        memberEligibility.reason === "CUSTOMER_NOT_ELIGIBLE" ||
        memberEligibility.reason === "MEMBER_SUSPENDED" ||
        memberEligibility.reason === "PHONE_NOT_VERIFIED" ||
        memberEligibility.reason === "CONSENT_REQUIRED"
      ) {
        result.status = "SKIPPED";
        result.reason = memberEligibility.reason;

        return result;
      }

      throw new Error(
        `LOYALTY_MILESTONE_ELIGIBILITY:${memberEligibility.reason}`,
      );
    }
  }

  // Prevent disputed membership activity
  // from generating new milestone rewards.

  const restrictions = await loadLoyaltyReviewRestrictions(tx, {
    memberId: member.id,
  });

  if (restrictions.blockMilestoneIssuance) {
    result.status = "SKIPPED";
    result.reason = "REQUIRES_OWNER_REVIEW";

    return result;
  }

  // Expire inactive available stamps before
  // evaluating the customer's reward balance.
  const expiration = await expireInactiveLoyaltyStamps(tx, {
    program,
    member,
    now,
  });

  result.expiredStampIds = expiration.expiredStampIds;

  // Load available stamps once.
  // The membership lock protects this collection
  // against other cooperating loyalty writers.
  let availableStamps: LoyaltyStamp[] = await tx.loyaltyStamp.findMany({
    where: {
      memberId: member.id,
      status: "AVAILABLE",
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

  // Prevent disputed historical purchases from
  // generating new milestone rewards.

  const historicalRestrictions =
    await loadLoyaltyHistoricalReviewRestrictions(tx, {
      saleIds: availableStamps.flatMap((stamp) =>
        stamp.saleId === null ? [] : [stamp.saleId],
      ),
    });

  if (historicalRestrictions.requiresOwnerReview) {
    result.status = "SKIPPED";
    result.reason = "REQUIRES_OWNER_REVIEW";
    result.remainingAvailableStamps = availableStamps.length;

    return result;
  }

  // Bound the issuance loop using the original
  // available stamp count.
  const maximumPossibleRewards = Math.floor(
    availableStamps.length / program.stampsRequired,
  );

  for (let index = 0; index < maximumPossibleRewards; index++) {
    // The core engine selects the oldest
    // eligible stamps and snapshots reward terms.
    const preparation = prepareLoyaltyMilestoneReward({
      program,
      member,
      stamps: availableStamps,
      now,
    });

    if (!preparation.success) {
      // The available balance should contain
      // enough stamps for this iteration.
      // Unexpected failures indicate inconsistent
      // state and must trigger a rollback.
      throw new Error(`LOYALTY_MILESTONE_PREPARATION:${preparation.reason}`);
    }

    const issue = preparation.data;

    // Never consume an individually disputed
    // stamp into a new milestone reward.
    // An unexpected conflict must roll back
    // the surrounding transaction.

    if (
      issue.stampIds.some(
        (stampId) =>
          restrictions.restrictedStampIds.includes(stampId),
      )
    ) {
      throw new Error(
        "LOYALTY_MILESTONE_RESTRICTED_STAMP",
      );
    }

    // Save the immutable reward snapshot.
    const persisted = await persistLoyaltyReward(tx, issue);

    // Available stamps must not generate
    // a reward that already exists.
    //
    // This also prevents silently reusing
    // a previously revoked reward identifier.
    if (persisted.duplicate) {
      throw new Error("LOYALTY_MILESTONE_REISSUANCE_CONFLICT");
    }

    const reward = persisted.record;

    // Consume all selected stamps inside
    // the same database transaction.
    const consumption = await consumeLoyaltyRewardStamps(tx, {
      reward,
      issue,
      consumedAt: now,
      actorUserId: actorUserId ?? null,
    });

    if (consumption.consumedCount !== issue.requiredStamps) {
      throw new Error("LOYALTY_MILESTONE_CONSUMPTION_MISMATCH");
    }

    // Record the reward issuance event.
    const audit = await appendLoyaltyAudit(tx, {
      memberId: member.id,

      action: "REWARD_ISSUED",

      actorUserId: actorUserId ?? null,

      entityType: "LoyaltyReward",
      entityId: reward.id,

      description: "Recompensa desbloqueada por acumulación de sellos.",

      newState: {
        type: reward.type,
        status: reward.status,

        discountPercent: reward.discountPercent,

        maximumDiscount: reward.maximumDiscount,

        minimumPurchase: reward.minimumPurchase,

        requiredStamps: reward.requiredStamps,

        protectTechnicianCommissions: reward.protectTechnicianCommissions,

        earnedAt: reward.earnedAt.toISOString(),

        expiresAt: reward.expiresAt.toISOString(),
      },

      metadata: {
        consumedStampCount: consumption.consumedCount,

        validityDays: reward.validityDays,
      },

      programVersion: reward.programVersion,

      idempotencyKey: `loyalty-audit:reward-issued:${reward.id}`,
    });

    if (audit.duplicate) {
      throw new Error("LOYALTY_MILESTONE_AUDIT_CONFLICT");
    }

    result.rewards.push({
      reward,
      consumedStampIds: consumption.consumedStampIds,
    });

    result.issuedRewardCount += 1;

    result.consumedStampCount += consumption.consumedCount;

    // Remove consumed stamps from the
    // in-memory collection before the
    // next issuance iteration.
    const consumedIds = new Set(consumption.consumedStampIds);

    availableStamps = availableStamps.filter(
      (stamp) => !consumedIds.has(stamp.id),
    );
  }

  // Verify the final persisted stamp balance.
  const finalAvailableCount = await tx.loyaltyStamp.count({
    where: {
      memberId: member.id,
      status: "AVAILABLE",
    },
  });

  if (finalAvailableCount !== availableStamps.length) {
    throw new Error("LOYALTY_FINAL_STAMP_BALANCE_MISMATCH");
  }

  if (finalAvailableCount >= program.stampsRequired) {
    throw new Error("LOYALTY_UNPROCESSED_MILESTONE_BALANCE");
  }

  result.remainingAvailableStamps = finalAvailableCount;

  if (result.issuedRewardCount > 0) {
    result.status = "ISSUED";
  } else {
    result.reason = "INSUFFICIENT_STAMPS";
  }

  return result;
}
