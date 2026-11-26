import type { Prisma, LoyaltyQualifyingVisit } from "@/generated/prisma/client";

import { loadLoyaltyQualifyingVisit } from "./qualifying-visit-repository";

import { appendLoyaltyAudit } from "./audit-repository";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyQualifyingVisitReversalInput = {
  memberId: number;
  saleId: number;

  correctedEligibleAmount: number;
  fullyRefunded: boolean;

  reason: string;
  actorUserId: number;

  programVersion: number;
  now: Date;
};

export type LoyaltyQualifyingVisitReversalResult = {
  status: "NOT_FOUND" | "PRESERVED" | "REVERSED" | "ALREADY_REVERSED";

  visit: LoyaltyQualifyingVisit | null;

  activityRecalculationRequired: boolean;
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

function validateInput(input: LoyaltyQualifyingVisitReversalInput): void {
  if (!isValidId(input.memberId) || !isValidId(input.saleId)) {
    throw new Error("LOYALTY_INVALID_VISIT_REVERSAL_IDENTITY");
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
    throw new Error("LOYALTY_INVALID_VISIT_REVERSAL_AMOUNT");
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 500
  ) {
    throw new Error("LOYALTY_INVALID_VISIT_REVERSAL_REASON");
  }

  if (!isValidDate(input.now)) {
    throw new Error("LOYALTY_INVALID_VISIT_REVERSAL_TIMESTAMP");
  }
}

export function getLoyaltyVisitReversalAuditKey(visitId: number): string {
  if (!isValidId(visitId)) {
    throw new Error("LOYALTY_INVALID_QUALIFYING_VISIT_ID");
  }

  return `loyalty-audit:visit-reversed:${visitId}`;
}

// Reverse qualifying activity without changing
// the original financial qualification snapshot.
//
// Required preconditions:
// - Caller holds program and membership locks.
// - Staff authorization has been verified.
// - Corrected eligible revenue is server-calculated.
// - The complete sale correction has been evaluated.
// - Associated stamp and reward changes occur
//   in the same surrounding transaction.
// - Membership activity is recalculated before commit.
//
// This service does not independently commit.
export async function reverseLoyaltyQualifyingVisit(
  tx: Prisma.TransactionClient,
  input: LoyaltyQualifyingVisitReversalInput,
): Promise<LoyaltyQualifyingVisitReversalResult> {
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

  const visit = await loadLoyaltyQualifyingVisit(tx, memberId, saleId);

  if (!visit) {
    return {
      status: "NOT_FOUND",
      visit: null,
      activityRecalculationRequired: false,
    };
  }

  // Verify the original qualification snapshot.
  if (
    !isValidId(visit.id) ||
    !isValidId(visit.programVersion) ||
    !isValidMoney(visit.qualifyingAmount) ||
    !isValidMoney(visit.minimumQualifyingPurchase) ||
    visit.minimumQualifyingPurchase === 0 ||
    visit.qualifyingAmount < visit.minimumQualifyingPurchase
  ) {
    throw new Error("LOYALTY_INVALID_ORIGINAL_VISIT_QUALIFICATION");
  }

  if (
    !isValidDate(visit.visitedAt) ||
    !isValidDate(visit.qualifiedAt) ||
    visit.qualifiedAt < visit.visitedAt ||
    now < visit.qualifiedAt
  ) {
    throw new Error("LOYALTY_INVALID_VISIT_REVERSAL_TIMESTAMP");
  }

  // Reversed activity is permanent.
  // Never restore or overwrite the original reversal.
  if (visit.status === "REVERSED") {
    if (
      visit.reversedAt === null ||
      !isValidDate(visit.reversedAt) ||
      visit.reversedAt < visit.qualifiedAt ||
      visit.reversedAt > now ||
      !visit.reversalReason?.trim()
    ) {
      throw new Error("LOYALTY_INCONSISTENT_REVERSED_VISIT");
    }

    return {
      status: "ALREADY_REVERSED",
      visit,
      activityRecalculationRequired: false,
    };
  }

  if (
    visit.status !== "QUALIFIED" ||
    visit.reversedAt !== null ||
    visit.reversalReason !== null
  ) {
    throw new Error("LOYALTY_INCONSISTENT_QUALIFYING_VISIT");
  }

  // Use the original qualification minimum,
  // not the current program configuration.
  const mustReverse =
    fullyRefunded || correctedEligibleAmount < visit.minimumQualifyingPurchase;

  if (!mustReverse) {
    return {
      status: "PRESERVED",
      visit,
      activityRecalculationRequired: false,
    };
  }

  // Update only mutable lifecycle fields.
  const updated = await tx.loyaltyQualifyingVisit.updateMany({
    where: {
      id: visit.id,
      memberId,
      saleId,

      status: "QUALIFIED",

      reversedAt: null,
      reversalReason: null,
    },

    data: {
      status: "REVERSED",

      reversedAt: now,
      reversalReason: reason,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_VISIT_REVERSAL_CONFLICT");
  }

  // Reload and verify the persisted reversal.
  const reversedVisit = await loadLoyaltyQualifyingVisit(tx, memberId, saleId);

  if (
    !reversedVisit ||
    reversedVisit.id !== visit.id ||
    reversedVisit.status !== "REVERSED" ||
    reversedVisit.reversedAt === null ||
    reversedVisit.reversedAt.getTime() !== now.getTime() ||
    reversedVisit.reversalReason !== reason
  ) {
    throw new Error("LOYALTY_VISIT_REVERSAL_VERIFICATION_FAILED");
  }

  // Preserve a permanent audit of the correction.
  const audit = await appendLoyaltyAudit(tx, {
    memberId,

    action: "VISIT_REVERSED",

    actorUserId,

    entityType: "LoyaltyQualifyingVisit",
    entityId: visit.id,

    description: "Visita elegible reversada en TEFF Rewards.",

    reason,

    previousState: {
      status: "QUALIFIED",

      qualifyingAmount: visit.qualifyingAmount,

      minimumQualifyingPurchase: visit.minimumQualifyingPurchase,

      stampAwarded: visit.stampAwarded,

      reversedAt: null,
    },

    newState: {
      status: "REVERSED",

      correctedEligibleAmount,

      fullyRefunded,

      reversedAt: now.toISOString(),
    },

    metadata: {
      saleId,

      visitDate: visit.visitDate,

      originalProgramVersion: visit.programVersion,
    },

    programVersion,

    idempotencyKey: getLoyaltyVisitReversalAuditKey(visit.id),
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_VISIT_REVERSAL_AUDIT_CONFLICT");
  }

  return {
    status: "REVERSED",
    visit: reversedVisit,
    activityRecalculationRequired: true,
  };
}
