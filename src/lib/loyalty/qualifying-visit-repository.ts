import type {
  Prisma,
  LoyaltyQualifyingVisit,
  LoyaltyQualifyingVisitSource,
} from "@/generated/prisma/client";

import { getLoyaltyLocalDate } from "./dates";

import { appendLoyaltyAudit } from "./audit-repository";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyQualifyingVisitInput = {
  memberId: number;
  saleId: number;

  source: LoyaltyQualifyingVisitSource;

  qualifyingAmount: number;
  minimumQualifyingPurchase: number;
  programVersion: number;

  visitedAt: Date;
  qualifiedAt: Date;

  stampAwarded: boolean;

  actorUserId?: number | null;
};

export type LoyaltyQualifyingVisitWriteResult = {
  record: LoyaltyQualifyingVisit;
  duplicate: boolean;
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

// The same member and sale must always resolve
// to the same qualifying activity identifier.
export function getLoyaltyQualifyingVisitKey(
  memberId: number,
  saleId: number,
): string {
  if (!isValidId(memberId) || !isValidId(saleId)) {
    throw new Error("LOYALTY_INVALID_QUALIFYING_VISIT_IDENTITY");
  }

  return `loyalty-visit:${memberId}:${saleId}`;
}

function validateInput(input: LoyaltyQualifyingVisitInput): void {
  getLoyaltyQualifyingVisitKey(input.memberId, input.saleId);

  if (input.actorUserId != null && !isValidId(input.actorUserId)) {
    throw new Error("LOYALTY_INVALID_ACTOR_ID");
  }

  if (input.source !== "CHECKOUT" && input.source !== "HISTORICAL_IMPORT") {
    throw new Error("LOYALTY_INVALID_QUALIFYING_VISIT_SOURCE");
  }

  if (
    !isValidMoney(input.qualifyingAmount) ||
    !isValidMoney(input.minimumQualifyingPurchase) ||
    input.minimumQualifyingPurchase === 0 ||
    input.qualifyingAmount < input.minimumQualifyingPurchase
  ) {
    throw new Error("LOYALTY_INVALID_QUALIFYING_VISIT_AMOUNT");
  }

  if (!isValidId(input.programVersion)) {
    throw new Error("LOYALTY_INVALID_PROGRAM_VERSION");
  }

  if (
    !isValidDate(input.visitedAt) ||
    !isValidDate(input.qualifiedAt) ||
    input.qualifiedAt < input.visitedAt
  ) {
    throw new Error("LOYALTY_INVALID_QUALIFYING_VISIT_TIMESTAMP");
  }

  if (typeof input.stampAwarded !== "boolean") {
    throw new Error("LOYALTY_INVALID_STAMP_AWARDED_FLAG");
  }
}

// Compare immutable business details.
//
// qualifiedAt is intentionally excluded because
// a legitimate retry may occur at a later time.
export function isSameLoyaltyQualifyingVisit(
  existing: LoyaltyQualifyingVisit,
  proposed: LoyaltyQualifyingVisitInput,
): boolean {
  validateInput(proposed);

  return (
    existing.memberId === proposed.memberId &&
    existing.saleId === proposed.saleId &&
    existing.source === proposed.source &&
    existing.visitDate === getLoyaltyLocalDate(proposed.visitedAt) &&
    existing.qualifyingAmount === proposed.qualifyingAmount &&
    existing.minimumQualifyingPurchase === proposed.minimumQualifyingPurchase &&
    existing.programVersion === proposed.programVersion &&
    existing.visitedAt.getTime() === proposed.visitedAt.getTime() &&
    existing.stampAwarded === proposed.stampAwarded &&
    existing.idempotencyKey ===
      getLoyaltyQualifyingVisitKey(proposed.memberId, proposed.saleId)
  );
}

// Load qualifying activity for a specific sale.
//
// All statuses are included because a reversed
// visit must still prevent automatic reprocessing.
export async function loadLoyaltyQualifyingVisit(
  tx: Prisma.TransactionClient,
  memberId: number,
  saleId: number,
): Promise<LoyaltyQualifyingVisit | null> {
  const idempotencyKey = getLoyaltyQualifyingVisitKey(memberId, saleId);

  const record = await tx.loyaltyQualifyingVisit.findUnique({
    where: {
      memberId_saleId: {
        memberId,
        saleId,
      },
    },
  });

  if (
    record &&
    (record.memberId !== memberId ||
      record.saleId !== saleId ||
      record.idempotencyKey !== idempotencyKey)
  ) {
    throw new Error("LOYALTY_INCONSISTENT_QUALIFYING_VISIT");
  }

  return record;
}

// Record qualifying activity and its audit event.
//
// Required preconditions:
// - Caller holds program and membership locks.
// - Customer identity has been verified.
// - Sale eligibility has been validated.
// - The financial snapshot is server-generated.
// - Stamp issuance, if applicable, has already
//   occurred within this same transaction.
//
// No independent transactions or connections.
export async function recordLoyaltyQualifyingVisit(
  tx: Prisma.TransactionClient,
  input: LoyaltyQualifyingVisitInput,
): Promise<LoyaltyQualifyingVisitWriteResult> {
  validateInput(input);

  const idempotencyKey = getLoyaltyQualifyingVisitKey(
    input.memberId,
    input.saleId,
  );

  const existing = await loadLoyaltyQualifyingVisit(
    tx,
    input.memberId,
    input.saleId,
  );

  if (existing) {
    if (!isSameLoyaltyQualifyingVisit(existing, input)) {
      throw new Error("LOYALTY_QUALIFYING_VISIT_IDEMPOTENCY_CONFLICT");
    }

    // Return the original record, including its
    // reversed status if it has been reversed.
    // Never restore a visit through this function.
    return {
      record: existing,
      duplicate: true,
    };
  }

  const visitDate = getLoyaltyLocalDate(input.visitedAt);

  const record = await tx.loyaltyQualifyingVisit.create({
    data: {
      memberId: input.memberId,
      saleId: input.saleId,

      status: "QUALIFIED",
      source: input.source,

      visitDate,

      qualifyingAmount: input.qualifyingAmount,

      minimumQualifyingPurchase: input.minimumQualifyingPurchase,

      programVersion: input.programVersion,

      visitedAt: input.visitedAt,
      qualifiedAt: input.qualifiedAt,

      stampAwarded: input.stampAwarded,

      idempotencyKey,
    },
  });

  const audit = await appendLoyaltyAudit(tx, {
    memberId: input.memberId,

    action: "VISIT_QUALIFIED",

    actorUserId: input.actorUserId ?? null,

    entityType: "LoyaltyQualifyingVisit",
    entityId: record.id,

    description: "Visita elegible registrada en TEFF Rewards.",

    newState: {
      status: "QUALIFIED",

      qualifyingAmount: input.qualifyingAmount,

      minimumQualifyingPurchase: input.minimumQualifyingPurchase,

      visitDate,

      visitedAt: input.visitedAt.toISOString(),

      stampAwarded: input.stampAwarded,
    },

    metadata: {
      saleId: input.saleId,
      source: input.source,
    },

    programVersion: input.programVersion,

    idempotencyKey: `loyalty-audit:visit-qualified:${input.memberId}:${input.saleId}`,
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_QUALIFYING_VISIT_AUDIT_CONFLICT");
  }

  return {
    record,
    duplicate: false,
  };
}
// Load the latest remaining qualifying activity.
//
// Includes qualifying purchases that did not
// award another stamp on the same calendar day.
//
// Reversed visits never contribute to membership
// activity or stamp inactivity calculations.
//
// The caller must hold the program and membership
// transaction locks before using this function.

export async function loadLatestLoyaltyQualifyingVisit(
  tx: Prisma.TransactionClient,
  memberId: number,
  now: Date,
): Promise<LoyaltyQualifyingVisit | null> {
  if (!isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_ACTIVITY_MEMBER_ID");
  }

  if (!isValidDate(now)) {
    throw new Error("LOYALTY_INVALID_ACTIVITY_TIMESTAMP");
  }

  const record = await tx.loyaltyQualifyingVisit.findFirst({
    where: {
      memberId,
      status: "QUALIFIED",
    },

    orderBy: [{ visitedAt: "desc" }, { id: "desc" }],
  });

  if (!record) {
    return null;
  }

  if (
    !isValidId(record.id) ||
    record.memberId !== memberId ||
    record.status !== "QUALIFIED" ||
    record.reversedAt !== null ||
    record.reversalReason !== null
  ) {
    throw new Error("LOYALTY_INCONSISTENT_QUALIFYING_ACTIVITY");
  }

  // Reuse existing immutable qualification
  // validation instead of duplicating the rules.
  validateInput({
    memberId: record.memberId,
    saleId: record.saleId,

    source: record.source,

    qualifyingAmount: record.qualifyingAmount,

    minimumQualifyingPurchase: record.minimumQualifyingPurchase,

    programVersion: record.programVersion,

    visitedAt: record.visitedAt,
    qualifiedAt: record.qualifiedAt,

    stampAwarded: record.stampAwarded,
  });

  if (record.visitedAt > now || record.qualifiedAt > now) {
    throw new Error("LOYALTY_FUTURE_QUALIFYING_ACTIVITY");
  }

  if (record.visitDate !== getLoyaltyLocalDate(record.visitedAt)) {
    throw new Error("LOYALTY_INCONSISTENT_ACTIVITY_VISIT_DATE");
  }

  const expectedKey = getLoyaltyQualifyingVisitKey(memberId, record.saleId);

  if (record.idempotencyKey !== expectedKey) {
    throw new Error("LOYALTY_INCONSISTENT_ACTIVITY_KEY");
  }

  return record;
}
