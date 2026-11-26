import type { Prisma, LoyaltyQualifyingVisit } from "@/generated/prisma/client";

import { evaluateLoyaltyStampEligibility } from "./stamp-eligibility";

import { loadLoyaltyStampCreditState } from "./stamp-repository";

import { expireInactiveLoyaltyStamps } from "./stamp-expiration";

import { appendLoyaltyAudit } from "./audit-repository";

import { loadLoyaltyReviewRestrictions } from "./review-restrictions";

import {
  loadLoyaltyQualifyingVisit,
  recordLoyaltyQualifyingVisit,
} from "./qualifying-visit-repository";

import { getLoyaltyLocalDate } from "./dates";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyPurchaseSummary,
  LoyaltyStampRecord,
  LoyaltyFailureReason,
} from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyStampAccumulationInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;

  customerId: number;
  saleId: number;

  visitAt: Date;
  now: Date;

  saleCompleted: boolean;

  purchase: LoyaltyPurchaseSummary;

  usedLoyaltyReward: boolean;

  actorUserId?: number | null;
};

export type LoyaltyStampAccumulationResult = {
  status: "AWARDED" | "SKIPPED" | "DUPLICATE";

  reason: LoyaltyFailureReason | null;

  stamp: LoyaltyStampRecord | null;

  qualifyingVisit: LoyaltyQualifyingVisit | null;

  member: LoyaltyMemberRecord;

  expiredStampIds: number[];

  activityUpdated: boolean;
};

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

// Process qualifying checkout activity.
//
// Required preconditions:
// - Caller holds program and membership locks.
// - Membership identity has been validated.
// - Sale and purchase details come from trusted
//   server-side financial records.
// - The original visit timestamp is preserved
//   across retries.
// - All writes participate in the same transaction.
//
// Never call external services here.
export async function accumulateLoyaltyStamp(
  tx: Prisma.TransactionClient,
  input: LoyaltyStampAccumulationInput,
): Promise<LoyaltyStampAccumulationResult> {
  const {
    program,
    member,
    customerId,
    saleId,
    visitAt,
    now,
    saleCompleted,
    purchase,
    usedLoyaltyReward,
    actorUserId,
  } = input;

  if (!isValidDate(visitAt) || !isValidDate(now) || visitAt > now) {
    throw new Error("LOYALTY_INVALID_VISIT_TIMESTAMP");
  }

  if (actorUserId != null && !isValidId(actorUserId)) {
    throw new Error("LOYALTY_INVALID_ACTOR_ID");
  }

  if (
    !isValidId(member.id) ||
    !isValidId(customerId) ||
    !isValidId(saleId) ||
    member.customerId !== customerId ||
    purchase.customerId !== customerId
  ) {
    throw new Error("LOYALTY_INVALID_STAMP_IDENTITY");
  }

  const result: LoyaltyStampAccumulationResult = {
    status: "SKIPPED",
    reason: null,
    stamp: null,
    qualifyingVisit: null,
    member,
    expiredStampIds: [],
    activityUpdated: false,
  };

  const visitDate = getLoyaltyLocalDate(visitAt);

  // Check durable qualifying activity before
  // evaluating current configuration or modifying
  // any customer balances.
  const existingVisit = await loadLoyaltyQualifyingVisit(tx, member.id, saleId);

  if (existingVisit) {
    // A previously reversed visit must never
    // automatically be reinstated.
    if (existingVisit.status === "REVERSED") {
      return {
        ...result,
        status: "DUPLICATE",
        reason: "SALE_ALREADY_PROCESSED",
        qualifyingVisit: existingVisit,
      };
    }

    // Validate the original business identity.
    // Do not compare against today's program
    // revision or current qualifying minimum.
    if (
      existingVisit.status !== "QUALIFIED" ||
      existingVisit.source !== "CHECKOUT" ||
      existingVisit.visitDate !== visitDate ||
      existingVisit.visitedAt.getTime() !== visitAt.getTime() ||
      existingVisit.qualifyingAmount !== purchase.finalEligibleAmount
    ) {
      throw new Error("LOYALTY_QUALIFYING_VISIT_CONFLICT");
    }

    const existingCredit = await loadLoyaltyStampCreditState(tx, {
      memberId: member.id,
      saleId,
      visitDate,
    });

    const existingStamp = existingCredit.existingSaleStamp;

    // The original stamp-awarded flag must
    // match the persisted stamp history.
    if (existingVisit.stampAwarded !== (existingStamp !== null)) {
      throw new Error("LOYALTY_VISIT_STAMP_INCONSISTENCY");
    }

    if (
      existingStamp &&
      (existingStamp.visitDate !== visitDate ||
        existingStamp.source !== "CHECKOUT" ||
        existingStamp.qualifyingAmount !== existingVisit.qualifyingAmount ||
        existingStamp.minimumQualifyingPurchase !==
          existingVisit.minimumQualifyingPurchase ||
        existingStamp.programVersion !== existingVisit.programVersion ||
        existingStamp.earnedAt.getTime() !== existingVisit.visitedAt.getTime())
    ) {
      throw new Error("LOYALTY_VISIT_STAMP_INCONSISTENCY");
    }

    return {
      ...result,
      status: "DUPLICATE",
      reason: "SALE_ALREADY_PROCESSED",
      stamp: existingStamp,
      qualifyingVisit: existingVisit,
    };
  }

  // New automatic checkout activity must
  // belong to the current Colombia calendar day.
  //
  // Previously processed visits are handled
  // above, including retries on later days.
  if (visitDate !== getLoyaltyLocalDate(now)) {
    throw new Error("LOYALTY_HISTORICAL_CHECKOUT_NOT_SUPPORTED");
  }

  // Evaluate qualification independently from
  // the daily stamp allowance.
  const eligibility = evaluateLoyaltyStampEligibility({
    program,
    member,
    customerId,
    saleId,
    visitDate,
    saleCompleted,
    purchase,
    alreadyEarnedStampForDay: false,
    usedLoyaltyReward,
  });

  if (!eligibility.success) {
    result.reason = eligibility.reason;

    return result;
  }

  if (
    !program.launchedAt ||
    !isValidDate(program.launchedAt) ||
    !isValidDate(member.enrolledAt) ||
    visitAt < program.launchedAt ||
    visitAt < member.enrolledAt
  ) {
    throw new Error("LOYALTY_INVALID_VISIT_LIFECYCLE");
  }

  const award = eligibility.data;

  const creditState = await loadLoyaltyStampCreditState(tx, {
    memberId: member.id,
    saleId,
    visitDate,
  });

  // An existing stamp without its qualifying
  // visit record indicates incomplete history.
  // Never silently reconstruct it.
  if (creditState.existingSaleStamp) {
    throw new Error("LOYALTY_STAMP_WITHOUT_QUALIFYING_VISIT");
  }

  if (
    member.lastQualifyingVisitAt !== null &&
    (!isValidDate(member.lastQualifyingVisitAt) ||
      member.lastQualifyingVisitAt > now)
  ) {
    throw new Error("LOYALTY_INVALID_LAST_QUALIFYING_VISIT");
  }

  if (
    member.lastQualifyingVisitAt !== null &&
    visitAt < member.lastQualifyingVisitAt
  ) {
    throw new Error("LOYALTY_OUT_OF_ORDER_VISIT");
  }

  // Prevent disputed activity from generating
  // new stamps or extending membership validity.

  const restrictions = await loadLoyaltyReviewRestrictions(tx, {
    memberId: member.id,
    saleId,
  });

  if (restrictions.blockStampAccumulation) {
    return {
      ...result,
      status: "SKIPPED",
      reason: "REQUIRES_OWNER_REVIEW",
    };
  }

  // Expire the old balance before updating
  // the membership's qualifying activity.
  const expiration = await expireInactiveLoyaltyStamps(tx, {
    program,
    member,
    now: visitAt,
  });

  result.expiredStampIds = expiration.expiredStampIds;

  // Award a stamp only if the daily allowance
  // remains available.
  if (!creditState.alreadyEarnedStampForDay) {
    const stamp = await tx.loyaltyStamp.create({
      data: {
        memberId: award.memberId,
        saleId: award.saleId,
        source: award.source,
        status: "AVAILABLE",

        visitDate: award.visitDate,

        qualifyingAmount: award.qualifyingAmount,

        minimumQualifyingPurchase: award.minimumQualifyingPurchase,

        programVersion: award.programVersion,

        earnedAt: visitAt,
        issuedAt: now,

        idempotencyKey: award.idempotencyKey,
      },
    });

    const audit = await appendLoyaltyAudit(tx, {
      memberId: member.id,

      action: "STAMP_EARNED",

      actorUserId: actorUserId ?? null,

      entityType: "LoyaltyStamp",
      entityId: stamp.id,

      description: "Sello acumulado por compra elegible.",

      newState: {
        status: "AVAILABLE",

        qualifyingAmount: award.qualifyingAmount,

        minimumQualifyingPurchase: award.minimumQualifyingPurchase,

        visitDate,
      },

      metadata: {
        saleId,
        customerId,
        earnedAt: visitAt.toISOString(),
        issuedAt: now.toISOString(),
      },

      programVersion: award.programVersion,

      idempotencyKey: `loyalty-audit:stamp-earned:${member.id}:${saleId}`,
    });

    if (audit.duplicate) {
      throw new Error("LOYALTY_STAMP_AUDIT_CONFLICT");
    }

    result.status = "AWARDED";
    result.stamp = stamp;
  } else {
    result.reason = "DAILY_STAMP_LIMIT_REACHED";
  }

  // Every qualifying sale receives a durable
  // visit record, including purchases that
  // do not generate another stamp.
  const qualifyingVisit = await recordLoyaltyQualifyingVisit(tx, {
    memberId: member.id,
    saleId,

    source: "CHECKOUT",

    qualifyingAmount: award.qualifyingAmount,

    minimumQualifyingPurchase: award.minimumQualifyingPurchase,

    programVersion: award.programVersion,

    visitedAt: visitAt,
    qualifiedAt: now,

    stampAwarded: result.stamp !== null,

    actorUserId: actorUserId ?? null,
  });

  if (qualifyingVisit.duplicate) {
    throw new Error("LOYALTY_UNEXPECTED_DUPLICATE_VISIT");
  }

  result.qualifyingVisit = qualifyingVisit.record;

  // Reset inactivity even if the customer
  // already earned a stamp today.
  const shouldUpdateActivity =
    member.lastQualifyingVisitAt === null ||
    visitAt > member.lastQualifyingVisitAt;

  if (shouldUpdateActivity) {
    const updated = await tx.loyaltyMember.updateMany({
      where: {
        id: member.id,
        customerId,
        status: "ACTIVE",

        lastQualifyingVisitAt: member.lastQualifyingVisitAt,
      },

      data: {
        lastQualifyingVisitAt: visitAt,
      },
    });

    if (updated.count !== 1) {
      throw new Error("LOYALTY_MEMBER_ACTIVITY_CONFLICT");
    }

    const updatedMember = await tx.loyaltyMember.findUnique({
      where: {
        id: member.id,
      },
    });

    if (!updatedMember) {
      throw new Error("LOYALTY_MEMBER_NOT_FOUND_AFTER_UPDATE");
    }

    result.member = updatedMember;
    result.activityUpdated = true;
  }

  return result;
}
