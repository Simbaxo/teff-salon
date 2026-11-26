import { isDeepStrictEqual } from "node:util";

import {
  Prisma,
  type LoyaltyAuditLog,
  type LoyaltyAuditAction,
} from "@/generated/prisma/client";

import { LOYALTY_PROGRAM_ID } from "./constants";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyAuditSnapshot = Record<
  string,
  string | number | boolean | null
>;

export type LoyaltyAuditInput = {
  memberId?: number | null;
  action: LoyaltyAuditAction;
  actorUserId?: number | null;

  entityType: string;
  entityId?: number | null;

  description: string;
  reason?: string | null;

  previousState?: LoyaltyAuditSnapshot | null;
  newState?: LoyaltyAuditSnapshot | null;
  metadata?: LoyaltyAuditSnapshot | null;

  programVersion: number;
  idempotencyKey: string;
};

export type LoyaltyAuditWriteResult = {
  record: LoyaltyAuditLog;
  duplicate: boolean;
};

const supportedActions = new Set<LoyaltyAuditAction>([
  "PROGRAM_CREATED",
  "PROGRAM_UPDATED",
  "PROGRAM_ACTIVATED",
  "PROGRAM_PAUSED",
  "MEMBER_ENROLLED",
  "MEMBER_SUSPENDED",
  "MEMBER_REACTIVATED",
  "CONSENT_UPDATED",
  "PHONE_VERIFIED",
  "STAMP_EARNED",
  "STAMP_CONSUMED",
  "STAMP_EXPIRED",
  "STAMP_REVERSED",
  "STAMP_RECOVERED",
  "REWARD_ISSUED",
  "REWARD_REDEEMED",
  "REWARD_EXPIRED",
  "REWARD_REVOKED",
  "REWARD_RESTORED",
  "REDEMPTION_REVERSED",
  "HISTORICAL_IMPORT",
  "MANUAL_ADJUSTMENT",
  "REVIEW_REQUIRED",
  "VISIT_QUALIFIED",
  "VISIT_REVERSED",
]);

// Defense-in-depth protection against accidentally
// recording sensitive authentication or customer data.
const sensitiveKeyPattern =
  /password|passwd|secret|token|otp|codehash|verificationcode|session|phone|email|credential|authorization|cookie|apikey|customername|address/i;

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function validateOptionalId(value: number | null | undefined): void {
  if (value !== null && value !== undefined && !isValidId(value)) {
    throw new Error("LOYALTY_INVALID_AUDIT_ID");
  }
}

function validateText(value: string, maximumLength: number): void {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > maximumLength
  ) {
    throw new Error("LOYALTY_INVALID_AUDIT_TEXT");
  }
}

// Only accept explicitly constructed, flat snapshots.
// Never pass complete customer or authentication records.
function normalizeSnapshot(
  snapshot: LoyaltyAuditSnapshot | null | undefined,
): LoyaltyAuditSnapshot | null {
  if (snapshot == null) {
    return null;
  }

  if (
    typeof snapshot !== "object" ||
    Array.isArray(snapshot) ||
    (Object.getPrototypeOf(snapshot) !== Object.prototype &&
      Object.getPrototypeOf(snapshot) !== null)
  ) {
    throw new Error("LOYALTY_INVALID_AUDIT_SNAPSHOT");
  }

  const entries = Object.entries(snapshot);

  if (entries.length > 50) {
    throw new Error("LOYALTY_AUDIT_SNAPSHOT_TOO_LARGE");
  }

  for (const [key, value] of entries) {
    const normalizedKey = key.replace(/[^a-zA-Z0-9]/g, "");

    if (sensitiveKeyPattern.test(normalizedKey)) {
      throw new Error("LOYALTY_SENSITIVE_AUDIT_FIELD");
    }

    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(key)) {
      throw new Error("LOYALTY_INVALID_AUDIT_SNAPSHOT_KEY");
    }

    if (
      value !== null &&
      typeof value !== "string" &&
      typeof value !== "number" &&
      typeof value !== "boolean"
    ) {
      throw new Error("LOYALTY_INVALID_AUDIT_SNAPSHOT");
    }

    if (typeof value === "number" && !Number.isSafeInteger(value)) {
      throw new Error("LOYALTY_INVALID_AUDIT_SNAPSHOT");
    }

    if (typeof value === "string" && value.length > 500) {
      throw new Error("LOYALTY_AUDIT_SNAPSHOT_TOO_LARGE");
    }
  }

  return Object.fromEntries(entries);
}

function normalizeAuditInput(input: LoyaltyAuditInput) {
  validateOptionalId(input.memberId);
  validateOptionalId(input.actorUserId);
  validateOptionalId(input.entityId);

  if (!supportedActions.has(input.action)) {
    throw new Error("LOYALTY_INVALID_AUDIT_ACTION");
  }

  if (!isValidId(input.programVersion)) {
    throw new Error("LOYALTY_INVALID_AUDIT_PROGRAM_VERSION");
  }

  validateText(input.entityType, 80);
  validateText(input.description, 1000);
  validateText(input.idempotencyKey, 250);

  if (!/^[a-zA-Z0-9:_-]+$/.test(input.idempotencyKey)) {
    throw new Error("LOYALTY_INVALID_AUDIT_IDEMPOTENCY_KEY");
  }

  if (input.reason != null) {
    validateText(input.reason, 1000);
  }

  return {
    programId: LOYALTY_PROGRAM_ID,
    memberId: input.memberId ?? null,
    action: input.action,
    actorUserId: input.actorUserId ?? null,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    description: input.description,
    reason: input.reason ?? null,
    previousState: normalizeSnapshot(input.previousState),
    newState: normalizeSnapshot(input.newState),
    metadata: normalizeSnapshot(input.metadata),
    programVersion: input.programVersion,
    idempotencyKey: input.idempotencyKey,
  };
}

type NormalizedAuditInput = ReturnType<typeof normalizeAuditInput>;

// Compare all relevant fields, including JSON snapshots.
// JSON object property ordering does not affect equality.
function matchesNormalizedAudit(
  existing: LoyaltyAuditLog,
  proposed: NormalizedAuditInput,
): boolean {
  return (
    existing.programId === proposed.programId &&
    existing.memberId === proposed.memberId &&
    existing.action === proposed.action &&
    existing.actorUserId === proposed.actorUserId &&
    existing.entityType === proposed.entityType &&
    existing.entityId === proposed.entityId &&
    existing.description === proposed.description &&
    existing.reason === proposed.reason &&
    existing.programVersion === proposed.programVersion &&
    existing.idempotencyKey === proposed.idempotencyKey &&
    isDeepStrictEqual(existing.previousState, proposed.previousState) &&
    isDeepStrictEqual(existing.newState, proposed.newState) &&
    isDeepStrictEqual(existing.metadata, proposed.metadata)
  );
}

export function isSameLoyaltyAuditEvent(
  existing: LoyaltyAuditLog,
  proposed: LoyaltyAuditInput,
): boolean {
  return matchesNormalizedAudit(existing, normalizeAuditInput(proposed));
}

// Append an audit event using the caller's transaction.
//
// The caller must already hold the appropriate program
// and membership locks.
//
// Never catch unique-constraint failures inside this
// transaction. Let the outer transaction roll back.
export async function appendLoyaltyAudit(
  tx: Prisma.TransactionClient,
  input: LoyaltyAuditInput,
): Promise<LoyaltyAuditWriteResult> {
  const proposed = normalizeAuditInput(input);

  const existing = await tx.loyaltyAuditLog.findUnique({
    where: {
      idempotencyKey: proposed.idempotencyKey,
    },
  });

  if (existing) {
    if (!matchesNormalizedAudit(existing, proposed)) {
      throw new Error("LOYALTY_AUDIT_IDEMPOTENCY_CONFLICT");
    }

    return {
      record: existing,
      duplicate: true,
    };
  }

  const record = await tx.loyaltyAuditLog.create({
    data: {
      ...proposed,

      // Use database NULL for absent optional
      // JSON snapshots.
      previousState: proposed.previousState ?? Prisma.DbNull,

      newState: proposed.newState ?? Prisma.DbNull,

      metadata: proposed.metadata ?? Prisma.DbNull,
    },
  });

  return {
    record,
    duplicate: false,
  };
}
