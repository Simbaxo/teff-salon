import type {
  Prisma,
  LoyaltyRedemption,
  LoyaltyAuditLog,
} from "@/generated/prisma/client";

import { getLoyaltyRedemptionKey } from "./redemption-repository";

import { getLoyaltyRedemptionReversalAuditKey } from "./redemption-reversal";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRefundEvidenceInput = {
  memberId: number;
  saleId: number;
  now: Date;
};

export type LoyaltyRefundEvidenceResult = {
  status:
    | "NO_REFUND_EVIDENCE"
    | "VERIFIED_FULL_REVERSAL"
    | "REQUIRES_OWNER_REVIEW";

  saleId: number;
  memberId: number;

  redemptionId: number | null;
  rewardId: number | null;

  reversedAt: Date | null;

  reviewReason: string | null;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function asSnapshot(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

// Validate the immutable loyalty audit against
// the original persisted redemption.
//
// This verifies loyalty reversal evidence only.
// It does not independently prove that money
// was returned through a payment provider.
export function isValidLoyaltyFullRefundEvidence(
  redemption: LoyaltyRedemption,
  audit: LoyaltyAuditLog,
  now: Date,
): boolean {
  if (
    !isValidDate(now) ||
    !isValidId(redemption.id) ||
    !isValidId(redemption.memberId) ||
    !isValidId(redemption.rewardId) ||
    !isValidId(redemption.saleId) ||
    !isValidId(redemption.recordedByUserId)
  ) {
    return false;
  }

  if (
    redemption.status !== "REVERSED" ||
    redemption.reversedAt === null ||
    !isValidDate(redemption.reversedAt) ||
    !isValidDate(redemption.redeemedAt) ||
    redemption.reversedAt < redemption.redeemedAt ||
    redemption.reversedAt > now ||
    !redemption.reversalReason?.trim() ||
    redemption.reviewReason !== null ||
    redemption.idempotencyKey !== getLoyaltyRedemptionKey(redemption.saleId)
  ) {
    return false;
  }

  if (
    audit.action !== "REDEMPTION_REVERSED" ||
    audit.memberId !== redemption.memberId ||
    audit.entityType !== "LoyaltyRedemption" ||
    audit.entityId !== redemption.id ||
    !isValidId(audit.actorUserId ?? 0) ||
    audit.reason !== redemption.reversalReason ||
    audit.idempotencyKey !== getLoyaltyRedemptionReversalAuditKey(redemption.id)
  ) {
    return false;
  }

  const previousState = asSnapshot(audit.previousState);

  const newState = asSnapshot(audit.newState);

  const metadata = asSnapshot(audit.metadata);

  if (!previousState || !newState || !metadata) {
    return false;
  }

  if (
    previousState.status !== "COMPLETED" ||
    previousState.rewardId !== redemption.rewardId ||
    previousState.eligibleSubtotal !== redemption.eligibleSubtotal ||
    previousState.discountAmount !== redemption.discountAmount ||
    previousState.finalEligibleAmount !== redemption.finalEligibleAmount ||
    previousState.protectedCommissionBaseAmount !==
      redemption.protectedCommissionBaseAmount ||
    previousState.redeemedAt !== redemption.redeemedAt.toISOString() ||
    previousState.reversedAt !== null
  ) {
    return false;
  }

  // Partial corrections must never be treated
  // as fully refunded purchases.
  if (
    newState.status !== "REVERSED" ||
    newState.fullyRefunded !== true ||
    newState.correctedEligibleAmount !== 0 ||
    newState.reversedAt !== redemption.reversedAt.toISOString()
  ) {
    return false;
  }

  if (!isValidDate(redemption.rewardExpiresAt)) {
    return false;
  }

  if (
    metadata.saleId !== redemption.saleId ||
    metadata.rewardId !== redemption.rewardId ||
    metadata.originalRecordedByUserId !== redemption.recordedByUserId ||
    metadata.originalProgramVersion !== redemption.programVersion ||
    metadata.originalRewardExpiresAt !==
      redemption.rewardExpiresAt.toISOString()
  ) {
    return false;
  }

  if (
    metadata.rewardType !== "WELCOME" &&
    metadata.rewardType !== "VISIT_MILESTONE"
  ) {
    return false;
  }

  return true;
}

// Read-only verification of a sale's loyalty
// reversal history.
//
// Required preconditions:
// - Program and membership locks are held.
// - Customer attribution has been verified.
// - A trusted financial refund workflow must
//   establish that the refund actually occurred.
//
// Never use this service alone to authorize
// a financial refund or restore a reward.
export async function loadLoyaltyRefundEvidence(
  tx: Prisma.TransactionClient,
  input: LoyaltyRefundEvidenceInput,
): Promise<LoyaltyRefundEvidenceResult> {
  const { memberId, saleId, now } = input;

  if (!isValidId(memberId) || !isValidId(saleId)) {
    throw new Error("LOYALTY_INVALID_REFUND_EVIDENCE_IDENTITY");
  }

  if (!isValidDate(now)) {
    throw new Error("LOYALTY_INVALID_REFUND_EVIDENCE_TIMESTAMP");
  }

  const result: LoyaltyRefundEvidenceResult = {
    status: "NO_REFUND_EVIDENCE",

    memberId,
    saleId,

    redemptionId: null,
    rewardId: null,

    reversedAt: null,

    reviewReason: null,
  };

  const redemption = await tx.loyaltyRedemption.findUnique({
    where: {
      saleId,
    },
  });

  // A different member's redemption cannot
  // establish this customer's refund history.
  if (!redemption || redemption.memberId !== memberId) {
    return result;
  }

  if (
    !isValidId(redemption.id) ||
    !isValidId(redemption.rewardId) ||
    redemption.saleId !== saleId ||
    redemption.idempotencyKey !== getLoyaltyRedemptionKey(saleId)
  ) {
    return {
      ...result,

      status: "REQUIRES_OWNER_REVIEW",

      reviewReason: "REFUND_REDEMPTION_IDENTITY_MISMATCH",
    };
  }

  result.redemptionId = redemption.id;
  result.rewardId = redemption.rewardId;

  if (redemption.status === "REQUIRES_REVIEW") {
    return {
      ...result,

      status: "REQUIRES_OWNER_REVIEW",

      reviewReason: "REFUND_REDEMPTION_REQUIRES_REVIEW",
    };
  }

  if (redemption.status === "COMPLETED") {
    return result;
  }

  if (redemption.status !== "REVERSED") {
    return {
      ...result,

      status: "REQUIRES_OWNER_REVIEW",

      reviewReason: "REFUND_REDEMPTION_STATUS_INVALID",
    };
  }

  const reversalAudit = await tx.loyaltyAuditLog.findUnique({
    where: {
      idempotencyKey: getLoyaltyRedemptionReversalAuditKey(redemption.id),
    },
  });

  if (!reversalAudit) {
    return {
      ...result,

      status: "REQUIRES_OWNER_REVIEW",

      reviewReason: "FULL_REFUND_AUDIT_NOT_FOUND",
    };
  }

  if (!isValidLoyaltyFullRefundEvidence(redemption, reversalAudit, now)) {
    return {
      ...result,

      status: "REQUIRES_OWNER_REVIEW",

      reviewReason: "FULL_REFUND_EVIDENCE_INVALID",
    };
  }

  return {
    ...result,

    status: "VERIFIED_FULL_REVERSAL",

    reversedAt: redemption.reversedAt,

    reviewReason: null,
  };
}
