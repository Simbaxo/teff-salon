import type { LoyaltyReviewCaseStatus } from "@/generated/prisma/client";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyReviewResolutionStatus = Extract<
  LoyaltyReviewCaseStatus,
  "RESOLVED" | "DISMISSED"
>;

export type LoyaltyReviewResolutionInput = {
  caseId: number;

  actorUserId: number;

  status: LoyaltyReviewResolutionStatus;

  resolutionNote: string;

  now: Date;
};

export type PreparedLoyaltyReviewResolution = {
  caseId: number;

  status: LoyaltyReviewResolutionStatus;

  resolvedByUserId: number;

  resolvedAt: Date;

  resolutionNote: string;

  idempotencyKey: string;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Generate one permanent resolution audit
// identifier for each administrative review case.
//
// A closed case cannot be reopened or resolved
// a second time.

export function getLoyaltyReviewResolutionAuditKey(caseId: number): string {
  if (!isValidId(caseId)) {
    throw new Error("LOYALTY_INVALID_REVIEW_CASE_ID");
  }

  return `loyalty-audit:review-resolution:${caseId}`;
}

// Validate and normalize administrative
// resolution input.
//
// This function does not authorize the actor,
// modify database records or independently
// approve financial refunds.

export function prepareLoyaltyReviewResolution(
  input: LoyaltyReviewResolutionInput,
): PreparedLoyaltyReviewResolution {
  const { caseId, actorUserId, status, now } = input;

  if (!isValidId(caseId)) {
    throw new Error("LOYALTY_INVALID_REVIEW_CASE_ID");
  }

  if (!isValidId(actorUserId)) {
    throw new Error("LOYALTY_INVALID_REVIEW_RESOLUTION_ACTOR");
  }

  if (status !== "RESOLVED" && status !== "DISMISSED") {
    throw new Error("LOYALTY_INVALID_REVIEW_RESOLUTION_STATUS");
  }

  if (!isValidDate(now)) {
    throw new Error("LOYALTY_INVALID_REVIEW_RESOLUTION_TIMESTAMP");
  }

  if (typeof input.resolutionNote !== "string") {
    throw new Error("LOYALTY_INVALID_REVIEW_RESOLUTION_NOTE");
  }

  const resolutionNote = input.resolutionNote.trim();

  if (resolutionNote.length === 0 || resolutionNote.length > 1000) {
    throw new Error("LOYALTY_INVALID_REVIEW_RESOLUTION_NOTE");
  }

  return {
    caseId,

    status,

    resolvedByUserId: actorUserId,

    resolvedAt: new Date(now.getTime()),

    resolutionNote,

    idempotencyKey: getLoyaltyReviewResolutionAuditKey(caseId),
  };
}
