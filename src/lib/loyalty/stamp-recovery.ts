import type { Prisma, LoyaltyStamp } from "@/generated/prisma/client";

import { appendLoyaltyAudit } from "./audit-repository";

import {
  loadLoyaltyHistoricalReviewRestrictions,
} from "./historical-review-restrictions";

import {
  loadLoyaltyReviewRestrictions,
  isLoyaltyRewardRestricted,
} from "./review-restrictions";

import {
  loadLoyaltyRewardForRedemption,
  loadEffectiveRewardRedemption,
} from "./redemption-repository";

import { calculateStampExpiration } from "./dates";

import { validateLoyaltyConfig } from "./validate-config";

import type { LoyaltyProgramConfig } from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyStampRecoveryInput = {
  program: LoyaltyProgramConfig;

  memberId: number;
  rewardId: number;

  reason: string;
  actorUserId: number;

  now: Date;
};

export type LoyaltyStampRecoveryResult = {
  status: "RECOVERED" | "EXPIRED" | "ALREADY_PROCESSED";

  rewardId: number;
  memberId: number;

  recoveredStampIds: number[];
  expiredStampIds: number[];
  reversedStampIds: number[];

  recoveredCount: number;
  expiredCount: number;

  lastQualifyingVisitAt: Date | null;
  expirationAt: Date | null;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

export function getLoyaltyStampRecoveryAuditKey(
  rewardId: number,
  stampId: number,
): string {
  if (!isValidId(rewardId) || !isValidId(stampId)) {
    throw new Error("LOYALTY_INVALID_STAMP_RECOVERY_IDENTITY");
  }

  return `loyalty-audit:stamp-recovered:${rewardId}:${stampId}`;
}

function validateInput(input: LoyaltyStampRecoveryInput): void {
  if (!isValidId(input.memberId) || !isValidId(input.rewardId)) {
    throw new Error("LOYALTY_INVALID_STAMP_RECOVERY_IDENTITY");
  }

  if (!isValidId(input.actorUserId)) {
    throw new Error("LOYALTY_INVALID_ACTOR_ID");
  }

  if (!validateLoyaltyConfig(input.program).valid) {
    throw new Error("LOYALTY_INVALID_PROGRAM_CONFIGURATION");
  }

  if (!isValidDate(input.now)) {
    throw new Error("LOYALTY_INVALID_STAMP_RECOVERY_TIMESTAMP");
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 500
  ) {
    throw new Error("LOYALTY_INVALID_STAMP_RECOVERY_REASON");
  }
}

// Recover valid consumed stamps from a revoked
// milestone reward without creating replacement stamps.
//
// Required preconditions:
// - Program and membership locks are held.
// - Sale correction has been authorized.
// - Invalidated qualifying visits and stamps have
//   already been reversed in this transaction.
// - The milestone reward has already been revoked.
// - Membership activity must be reconciled before commit.
//
// This service does not independently commit.
export async function recoverLoyaltyRewardStamps(
  tx: Prisma.TransactionClient,
  input: LoyaltyStampRecoveryInput,
): Promise<LoyaltyStampRecoveryResult> {
  validateInput(input);

  const { program, memberId, rewardId, actorUserId, now } = input;

  const reason = input.reason.trim();

  const member = await tx.loyaltyMember.findUnique({
    where: {
      id: memberId,
    },
  });

  if (!member || member.id !== memberId) {
    throw new Error("LOYALTY_STAMP_RECOVERY_MEMBER_NOT_FOUND");
  }

  const reward = await loadLoyaltyRewardForRedemption(tx, rewardId, memberId);

  if (!reward || reward.id !== rewardId || reward.memberId !== memberId) {
    throw new Error("LOYALTY_STAMP_RECOVERY_REWARD_NOT_FOUND");
  }

  if (reward.type !== "VISIT_MILESTONE" || !isValidId(reward.requiredStamps)) {
    throw new Error("LOYALTY_INVALID_STAMP_RECOVERY_REWARD");
  }

  if (
    reward.status !== "REVOKED" ||
    reward.revokedAt === null ||
    !isValidDate(reward.revokedAt) ||
    !isValidDate(reward.issuedAt) ||
    !isValidDate(reward.expiresAt) ||
    reward.revokedAt < reward.issuedAt ||
    reward.revokedAt >= reward.expiresAt ||
    reward.revokedAt > now ||
    reward.redeemedAt !== null ||
    reward.expiredAt !== null ||
    !reward.reason?.trim()
  ) {
    throw new Error("LOYALTY_REWARD_NOT_ELIGIBLE_FOR_STAMP_RECOVERY");
  }

  const effectiveRedemption = await loadEffectiveRewardRedemption(
    tx,
    rewardId,
    memberId,
  );

  if (effectiveRedemption) {
    throw new Error("LOYALTY_STAMP_RECOVERY_EFFECTIVE_REDEMPTION");
  }

  // Recalculate qualifying activity directly from
  // the ledger rather than trusting a potentially
  // outdated membership activity timestamp.
  const latestVisit = await tx.loyaltyQualifyingVisit.findFirst({
    where: {
      memberId,
      status: "QUALIFIED",
    },

    orderBy: [{ visitedAt: "desc" }, { id: "desc" }],
  });

  if (
    latestVisit &&
    (latestVisit.memberId !== memberId ||
      latestVisit.status !== "QUALIFIED" ||
      !isValidDate(latestVisit.visitedAt) ||
      latestVisit.visitedAt > now ||
      latestVisit.reversedAt !== null ||
      latestVisit.reversalReason !== null)
  ) {
    throw new Error("LOYALTY_INVALID_RECOVERY_QUALIFYING_ACTIVITY");
  }

  const lastQualifyingVisitAt = latestVisit?.visitedAt ?? null;

  const expirationAt = calculateStampExpiration(
    lastQualifyingVisitAt,
    program.stampInactivityDays,
  );

  const result: LoyaltyStampRecoveryResult = {
    status: "ALREADY_PROCESSED",

    rewardId,
    memberId,

    recoveredStampIds: [],
    expiredStampIds: [],
    reversedStampIds: [],

    recoveredCount: 0,
    expiredCount: 0,

    lastQualifyingVisitAt,
    expirationAt,
  };

  // Load all stamps still associated with the
  // revoked reward, including reversed stamps.
  const stamps = await tx.loyaltyStamp.findMany({
    where: {
      rewardId,
    },

    orderBy: {
      id: "asc",
    },
  });

  const candidates: LoyaltyStamp[] = [];
  const seenStampIds = new Set<number>();

  for (const stamp of stamps) {
    if (
      !isValidId(stamp.id) ||
      stamp.memberId !== memberId ||
      stamp.rewardId !== rewardId ||
      seenStampIds.has(stamp.id)
    ) {
      throw new Error("LOYALTY_STAMP_RECOVERY_OWNERSHIP_MISMATCH");
    }

    seenStampIds.add(stamp.id);

    if (
      !isValidDate(stamp.earnedAt) ||
      !isValidDate(stamp.issuedAt) ||
      stamp.consumedAt === null ||
      !isValidDate(stamp.consumedAt) ||
      stamp.earnedAt > stamp.issuedAt ||
      stamp.issuedAt > stamp.consumedAt ||
      stamp.consumedAt < reward.issuedAt ||
      stamp.consumedAt >= reward.expiresAt ||
      stamp.consumedAt > reward.revokedAt ||
      stamp.expiredAt !== null
    ) {
      throw new Error("LOYALTY_INVALID_STAMP_RECOVERY_HISTORY");
    }

    // Reversed stamps must never be recovered.
    if (stamp.status === "REVERSED") {
      if (
        stamp.reversedAt === null ||
        !isValidDate(stamp.reversedAt) ||
        stamp.reversedAt < stamp.consumedAt ||
        stamp.reversedAt > now ||
        !stamp.reason?.trim()
      ) {
        throw new Error("LOYALTY_INVALID_REVERSED_STAMP_HISTORY");
      }

      result.reversedStampIds.push(stamp.id);
      continue;
    }

    if (stamp.status !== "CONSUMED" || stamp.reversedAt !== null) {
      throw new Error("LOYALTY_STAMP_NOT_ELIGIBLE_FOR_RECOVERY");
    }

    candidates.push(stamp);
  }

  // A refund-based reward revocation must have
  // at least one invalidated original stamp.
  if (result.reversedStampIds.length === 0) {
    throw new Error("LOYALTY_STAMP_RECOVERY_MISSING_REVERSED_STAMP");
  }

  // Verify completed recovery history before
  // accepting a repeated request.
  const previousRecoveries = await tx.loyaltyAuditLog.findMany({
    where: {
      memberId,
      action: "STAMP_RECOVERED",

      idempotencyKey: {
        startsWith: `loyalty-audit:stamp-recovered:${rewardId}:`,
      },
    },
  });

  const previouslyProcessedIds = new Set<number>();

  for (const audit of previousRecoveries) {
    if (
      audit.entityType !== "LoyaltyStamp" ||
      !isValidId(audit.entityId ?? 0)
    ) {
      throw new Error("LOYALTY_INVALID_STAMP_RECOVERY_AUDIT");
    }

    const stampId = audit.entityId!;

    if (
      audit.idempotencyKey !==
        getLoyaltyStampRecoveryAuditKey(rewardId, stampId) ||
      seenStampIds.has(stampId) ||
      previouslyProcessedIds.has(stampId)
    ) {
      throw new Error("LOYALTY_INCONSISTENT_STAMP_RECOVERY_HISTORY");
    }

    previouslyProcessedIds.add(stampId);
  }

  if (stamps.length + previouslyProcessedIds.size !== reward.requiredStamps) {
    throw new Error("LOYALTY_STAMP_RECOVERY_COUNT_MISMATCH");
  }

  // Verify the exact original milestone stamp set.
  //
  // Include both stamps still linked to the revoked
  // reward and stamps already recovered through
  // previously committed recovery operations.

  const originalStampIds = [
    ...seenStampIds,
    ...previouslyProcessedIds,
  ].sort((a, b) => a - b);

  const expectedRewardKey =
    `loyalty-milestone:${memberId}:${originalStampIds.join("-")}`;

  if (reward.idempotencyKey !== expectedRewardKey) {
    throw new Error(
      "LOYALTY_STAMP_RECOVERY_ORIGINAL_SET_MISMATCH",
    );
  }

  if (candidates.length === 0) {
    return result;
  }

  // Previous recoveries must have completed
  // atomically, not in separate partial batches.
  if (previouslyProcessedIds.size > 0) {
    throw new Error("LOYALTY_PARTIAL_STAMP_RECOVERY_DETECTED");
  }

  // Prevent disputed rewards or membership
  // activity from generating recovered stamps.

  const restrictions = await loadLoyaltyReviewRestrictions(tx, {
    memberId,
  });

  if (
    restrictions.blockStampAccumulation ||
    isLoyaltyRewardRestricted(restrictions, rewardId)
  ) {
    throw new Error(
      "LOYALTY_STAMP_RECOVERY_PENDING_REVIEW",
    );
  }

  if (
    candidates.some(
      (stamp) =>
        restrictions.restrictedStampIds.includes(stamp.id),
    )
  ) {
    throw new Error(
      "LOYALTY_STAMP_RECOVERY_RESTRICTED_STAMP",
    );
  }

  // Check every original sale still associated
  // with this revoked milestone before recovery.

  const historicalRestrictions =
    await loadLoyaltyHistoricalReviewRestrictions(tx, {
      saleIds: stamps.flatMap((stamp) =>
        stamp.saleId === null ? [] : [stamp.saleId],
      ),
    });

  if (historicalRestrictions.requiresOwnerReview) {
    throw new Error(
      "LOYALTY_STAMP_RECOVERY_HISTORICAL_SALE_PENDING_REVIEW",
    );
  }

  // Verify that each remaining stamp still
  // corresponds to valid qualifying activity.
  for (const stamp of candidates) {
    if (stamp.source === "MANUAL_ADJUSTMENT") {
      // Manual stamp recovery requires a separately
      // defined administrative qualification policy.
      throw new Error("LOYALTY_MANUAL_STAMP_RECOVERY_REQUIRES_REVIEW");
    }

    if (stamp.saleId === null || !isValidId(stamp.saleId)) {
      throw new Error("LOYALTY_STAMP_RECOVERY_MISSING_SALE");
    }

    const visit = await tx.loyaltyQualifyingVisit.findUnique({
      where: {
        memberId_saleId: {
          memberId,
          saleId: stamp.saleId,
        },
      },
    });

    if (
      !visit ||
      visit.memberId !== memberId ||
      visit.saleId !== stamp.saleId ||
      visit.status !== "QUALIFIED" ||
      !visit.stampAwarded ||
      visit.reversedAt !== null ||
      visit.reversalReason !== null ||
      visit.source !== stamp.source ||
      visit.visitDate !== stamp.visitDate ||
      visit.qualifyingAmount !== stamp.qualifyingAmount ||
      visit.minimumQualifyingPurchase !== stamp.minimumQualifyingPurchase ||
      visit.programVersion !== stamp.programVersion ||
      visit.visitedAt.getTime() !== stamp.earnedAt.getTime()
    ) {
      throw new Error("LOYALTY_STAMP_RECOVERY_VISIT_MISMATCH");
    }

    if (
      lastQualifyingVisitAt === null ||
      stamp.earnedAt > lastQualifyingVisitAt
    ) {
      throw new Error("LOYALTY_STAMP_RECOVERY_ACTIVITY_MISMATCH");
    }
  }

  if (expirationAt === null) {
    throw new Error("LOYALTY_STAMP_RECOVERY_MISSING_ACTIVITY");
  }

  const inactivityExpired = now >= expirationAt;

  // All candidates are validated before
  // modifying any stamp balances.
  for (const stamp of candidates) {
    const finalStatus = inactivityExpired ? "EXPIRED" : "AVAILABLE";

    const updated = await tx.loyaltyStamp.updateMany({
      where: {
        id: stamp.id,
        memberId,
        rewardId,

        status: "CONSUMED",

        consumedAt: stamp.consumedAt,
        expiredAt: null,
        reversedAt: null,
      },

      data: {
        status: finalStatus,

        rewardId: null,
        consumedAt: null,

        expiredAt: inactivityExpired ? expirationAt : null,

        reason: inactivityExpired ? "INACTIVITY_EXPIRATION" : null,
      },
    });

    if (updated.count !== 1) {
      throw new Error("LOYALTY_STAMP_RECOVERY_CONFLICT");
    }

    const recoveredStamp = await tx.loyaltyStamp.findUnique({
      where: {
        id_memberId: {
          id: stamp.id,
          memberId,
        },
      },
    });

    if (
      !recoveredStamp ||
      recoveredStamp.status !== finalStatus ||
      recoveredStamp.rewardId !== null ||
      recoveredStamp.consumedAt !== null ||
      recoveredStamp.reversedAt !== null ||
      recoveredStamp.expiredAt?.getTime() !==
        (inactivityExpired ? expirationAt.getTime() : undefined) ||
      recoveredStamp.qualifyingAmount !== stamp.qualifyingAmount ||
      recoveredStamp.minimumQualifyingPurchase !==
        stamp.minimumQualifyingPurchase ||
      recoveredStamp.programVersion !== stamp.programVersion ||
      recoveredStamp.earnedAt.getTime() !== stamp.earnedAt.getTime() ||
      recoveredStamp.issuedAt.getTime() !== stamp.issuedAt.getTime()
    ) {
      throw new Error("LOYALTY_STAMP_RECOVERY_VERIFICATION_FAILED");
    }

    // Preserve the previous consumption event
    // before the original stamp is reused.
    const audit = await appendLoyaltyAudit(tx, {
      memberId,

      action: "STAMP_RECOVERED",

      actorUserId,

      entityType: "LoyaltyStamp",
      entityId: stamp.id,

      description: inactivityExpired
        ? "Sello recuperado sin saldo disponible por vencimiento."
        : "Sello recuperado después de revocar una recompensa.",

      reason,

      previousState: {
        status: "CONSUMED",

        rewardId,

        consumedAt: stamp.consumedAt!.toISOString(),
      },

      newState: {
        status: finalStatus,

        rewardId: null,
        consumedAt: null,

        expiredAt: inactivityExpired ? expirationAt.toISOString() : null,
      },

      metadata: {
        revokedRewardId: rewardId,

        originalProgramVersion: stamp.programVersion,

        recoveredAt: now.toISOString(),

        inactivityExpired,
      },

      programVersion: program.version,

      idempotencyKey: getLoyaltyStampRecoveryAuditKey(rewardId, stamp.id),
    });

    if (audit.duplicate) {
      throw new Error("LOYALTY_STAMP_RECOVERY_AUDIT_CONFLICT");
    }

    if (inactivityExpired) {
      result.expiredStampIds.push(stamp.id);
    } else {
      result.recoveredStampIds.push(stamp.id);
    }
  }

  result.recoveredCount = result.recoveredStampIds.length;

  result.expiredCount = result.expiredStampIds.length;

  result.status = inactivityExpired ? "EXPIRED" : "RECOVERED";

  // Confirm no consumed stamps remain attached
  // to the revoked reward.
  const remainingConsumedCount = await tx.loyaltyStamp.count({
    where: {
      rewardId,
      memberId,
      status: "CONSUMED",
    },
  });

  if (remainingConsumedCount !== 0) {
    throw new Error("LOYALTY_STAMP_RECOVERY_INCOMPLETE");
  }

  return result;
}
