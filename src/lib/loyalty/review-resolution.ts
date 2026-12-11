import { isDeepStrictEqual } from "node:util";
import type {
  Prisma,
  LoyaltyReviewCase,
  LoyaltyAuditLog,
} from "@/generated/prisma/client";
import {
  prepareLoyaltyReviewResolution,
  type LoyaltyReviewResolutionInput,
} from "./review-resolution-validation";
import { prepareLoyaltyReviewCase } from "./review-case-validation";
import { verifyExistingReviewAudit } from "./review-case-repository";
import { appendLoyaltyAudit } from "./audit-repository";
import { scheduleOptionalLoyaltyWalletSync } from "./wallet-sync-safety";
import { assertLoyaltyReviewClosureVerified } from "./review-closure-verification";

export type LoyaltyReviewResolutionResult = {
  record: LoyaltyReviewCase;
  audit: LoyaltyAuditLog;
  duplicate: boolean;
};

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Reconstruct the original review preparation
// from immutable persisted case information.

function reconstructOriginalReview(record: LoyaltyReviewCase) {
  const metadata = record.metadata;

  if (
    metadata === null ||
    typeof metadata !== "object" ||
    Array.isArray(metadata)
  ) {
    throw new Error("LOYALTY_INVALID_REVIEW_CASE_METADATA");
  }

  const correctedEligibleAmount = metadata.correctedEligibleAmount;

  const fullyRefunded = metadata.fullyRefunded;

  if (
    typeof correctedEligibleAmount !== "number" ||
    typeof fullyRefunded !== "boolean"
  ) {
    throw new Error("LOYALTY_INVALID_REVIEW_CASE_METADATA");
  }

  const prepared = prepareLoyaltyReviewCase({
    memberId: record.memberId,
    saleId: record.saleId,

    rewardId: record.rewardId,
    stampId: record.stampId,
    redemptionId: record.redemptionId,

    type: record.type,

    reason: record.reason,

    correctedEligibleAmount,
    fullyRefunded,

    programVersion: record.programVersion,

    actorUserId: record.createdByUserId,

    now: record.createdAt,
  });

  if (
    record.programId !== prepared.programId ||
    record.reason !== prepared.reason ||
    record.idempotencyKey !== prepared.idempotencyKey ||
    !isDeepStrictEqual(record.metadata, prepared.metadata)
  ) {
    throw new Error("LOYALTY_INCONSISTENT_REVIEW_CASE");
  }

  return prepared;
}

function buildResolutionAudit(
  record: LoyaltyReviewCase,
  programVersion: number,
  idempotencyKey: string,
) {
  if (
    record.status === "PENDING" ||
    record.resolvedByUserId === null ||
    record.resolvedAt === null ||
    record.resolutionNote === null
  ) {
    throw new Error("LOYALTY_INCOMPLETE_REVIEW_RESOLUTION");
  }

  return {
    memberId: record.memberId,

    action: "MANUAL_ADJUSTMENT" as const,

    actorUserId: record.resolvedByUserId,

    entityType: "LoyaltyReviewCase",
    entityId: record.id,

    description: "Cierre administrativo de un caso de TEFF Rewards.",

    reason: record.resolutionNote,

    previousState: {
      status: "PENDING",
      resolvedAt: null,
      resolvedByUserId: null,
    },

    newState: {
      status: record.status,

      resolvedAt: record.resolvedAt.toISOString(),

      resolvedByUserId: record.resolvedByUserId,
    },

    metadata: {
      operation: "REVIEW_CASE_RESOLUTION",

      saleId: record.saleId,
      rewardId: record.rewardId,
      stampId: record.stampId,
      redemptionId: record.redemptionId,

      originalProgramVersion: record.programVersion,

      financialAdjustmentPerformed: false,
      rewardAdjustmentPerformed: false,
    },

    programVersion,

    idempotencyKey,
  };
}

// Close an administrative review case.
//
// Required preconditions:
// - Actor identity comes from an authenticated
//   server-side session, not the request body.
// - Caller holds the program lock and applicable
//   membership transaction lock.
// - Case closure and its audit must commit
//   or roll back together.
//
// Closing a case does not authorize financial
// refunds, restore rewards, modify commissions
// or independently resolve loyalty balances.

export async function resolveLoyaltyReviewCase(
  tx: Prisma.TransactionClient,
  input: LoyaltyReviewResolutionInput,
): Promise<LoyaltyReviewResolutionResult> {
  const prepared = prepareLoyaltyReviewResolution(input);

  // Verify OWNER authorization before reading
  // administrative review information.

  const actor = await tx.user.findUnique({
    where: {
      id: prepared.resolvedByUserId,
    },

    select: {
      id: true,
      role: true,
      active: true,
    },
  });

  if (
    !actor ||
    actor.id !== prepared.resolvedByUserId ||
    !actor.active ||
    actor.role !== "OWNER"
  ) {
    throw new Error("LOYALTY_REVIEW_RESOLUTION_NOT_AUTHORIZED");
  }

  const existing = await tx.loyaltyReviewCase.findUnique({
    where: {
      id: prepared.caseId,
    },
  });

  if (!existing) {
    throw new Error("LOYALTY_REVIEW_CASE_NOT_FOUND");
  }

  if (existing.id !== prepared.caseId) {
    throw new Error("LOYALTY_REVIEW_CASE_IDENTITY_MISMATCH");
  }

  if (
    !isValidDate(existing.createdAt) ||
    prepared.resolvedAt < existing.createdAt
  ) {
    throw new Error("LOYALTY_REVIEW_RESOLUTION_BEFORE_CREATION");
  }

  // Verify the original case and its immutable
  // creation audit before allowing resolution.

  const original = reconstructOriginalReview(existing);

  await verifyExistingReviewAudit(tx, existing, original);

  const existingResolutionAudit = await tx.loyaltyAuditLog.findUnique({
    where: {
      idempotencyKey: prepared.idempotencyKey,
    },
  });

  // Handle retries of a previously closed case.

  if (existing.status !== "PENDING") {
    if (existing.status !== "RESOLVED" && existing.status !== "DISMISSED") {
      throw new Error("LOYALTY_INVALID_STORED_REVIEW_STATUS");
    }

    if (
      existing.resolvedAt === null ||
      !isValidDate(existing.resolvedAt) ||
      existing.resolvedAt < existing.createdAt ||
      existing.resolvedAt > prepared.resolvedAt ||
      existing.resolvedByUserId === null ||
      existing.resolutionNote === null
    ) {
      throw new Error("LOYALTY_INCONSISTENT_REVIEW_RESOLUTION");
    }

    prepareLoyaltyReviewResolution({
      caseId: existing.id,

      actorUserId: existing.resolvedByUserId,

      status: existing.status,

      resolutionNote: existing.resolutionNote,

      now: existing.resolvedAt,
    });

    if (
      existing.status !== prepared.status ||
      existing.resolutionNote !== prepared.resolutionNote ||
      existing.resolvedByUserId !== prepared.resolvedByUserId
    ) {
      throw new Error("LOYALTY_REVIEW_CASE_ALREADY_CLOSED");
    }

    if (!existingResolutionAudit) {
      throw new Error("LOYALTY_REVIEW_RESOLUTION_AUDIT_NOT_FOUND");
    }

    if (
      !Number.isSafeInteger(existingResolutionAudit.programVersion) ||
      existingResolutionAudit.programVersion <= 0
    ) {
      throw new Error("LOYALTY_REVIEW_RESOLUTION_AUDIT_MISMATCH");
    }

    const expectedAudit = buildResolutionAudit(
      existing,
      existingResolutionAudit.programVersion,
      prepared.idempotencyKey,
    );

    if (
      existingResolutionAudit.programId !== existing.programId ||
      Object.entries(expectedAudit).some(
        ([key, value]) =>
          !isDeepStrictEqual(
            existingResolutionAudit[key as keyof LoyaltyAuditLog],
            value,
          ),
      )
    ) {
      throw new Error("LOYALTY_REVIEW_RESOLUTION_AUDIT_MISMATCH");
    }

    return {
      record: existing,
      audit: existingResolutionAudit,
      duplicate: true,
    };
  }

  // Pending cases must not contain resolution
  // fields or a previously created resolution audit.

  if (
    existing.resolvedByUserId !== null ||
    existing.resolvedAt !== null ||
    existing.resolutionNote !== null ||
    existingResolutionAudit !== null
  ) {
    throw new Error("LOYALTY_INCONSISTENT_PENDING_REVIEW");
  }

  const program = await tx.loyaltyProgram.findUnique({
    where: {
      id: existing.programId,
    },

    select: {
      id: true,
      version: true,
    },
  });

  if (
    !program ||
    program.id !== existing.programId ||
    !Number.isSafeInteger(program.version) ||
    program.version <= 0 ||
    program.version > 2_147_483_647
  ) {
    throw new Error("LOYALTY_INVALID_REVIEW_RESOLUTION_PROGRAM");
  }

  // OWNER authorization and a written explanation
  // do not independently establish reconciliation.
  //
  // Keep restrictions active until the underlying
  // issue has been verified by a trusted workflow.

  assertLoyaltyReviewClosureVerified(existing.type);

  // Conditionally close the existing pending case.
  // Never overwrite an already completed resolution.

  const updated = await tx.loyaltyReviewCase.updateMany({
    where: {
      id: existing.id,
      programId: existing.programId,

      status: "PENDING",

      resolvedByUserId: null,
      resolvedAt: null,
      resolutionNote: null,
    },

    data: {
      status: prepared.status,

      resolvedByUserId: prepared.resolvedByUserId,

      resolvedAt: prepared.resolvedAt,

      resolutionNote: prepared.resolutionNote,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_REVIEW_RESOLUTION_CONFLICT");
  }

  const record = await tx.loyaltyReviewCase.findUnique({
    where: {
      id: existing.id,
    },
  });

  if (!record) {
    throw new Error("LOYALTY_REVIEW_CASE_NOT_FOUND_AFTER_UPDATE");
  }

  // Verify that only the permitted lifecycle
  // fields changed during administrative closure.

  const expectedRecord: LoyaltyReviewCase = {
    ...existing,

    status: prepared.status,

    resolvedByUserId: prepared.resolvedByUserId,

    resolvedAt: prepared.resolvedAt,

    resolutionNote: prepared.resolutionNote,

    updatedAt: record.updatedAt,
  };

  if (
    !isValidDate(record.updatedAt) ||
    !isDeepStrictEqual(record, expectedRecord)
  ) {
    throw new Error("LOYALTY_REVIEW_RESOLUTION_WRITE_MISMATCH");
  }

  const auditInput = buildResolutionAudit(
    record,
    program.version,
    prepared.idempotencyKey,
  );

  const audit = await appendLoyaltyAudit(tx, auditInput);

  if (audit.duplicate) {
    throw new Error("LOYALTY_REVIEW_RESOLUTION_AUDIT_CONFLICT");
  }

  // Closing a review may remove membership restrictions.
  // Cases without an attributed member have no pass to update.
  if (record.memberId !== null) {
    await scheduleOptionalLoyaltyWalletSync(tx, {
      memberId: record.memberId,
      now: prepared.resolvedAt,
    });
  }

  return {
    record,
    audit: audit.record,
    duplicate: false,
  };
}
