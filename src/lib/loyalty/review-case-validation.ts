import type { LoyaltyReviewCaseType } from "@/generated/prisma/client";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export const LOYALTY_REVIEW_CASE_TYPES = [
  "REDEEMED_REWARD_INVALIDATED",
  "REDEEMED_REFERRAL_INVALIDATED",
  "PARTIAL_REFUND",
  "WELCOME_REFUND_VERIFICATION",
  "REWARD_RESTORATION_BLOCKED",
  "INCONSISTENT_ACTIVITY",
  "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
  "MANUAL_STAMP_REVIEW",
] as const satisfies readonly LoyaltyReviewCaseType[];

export type LoyaltyReviewCaseInput = {
  memberId: number | null;
  saleId: number;

  rewardId?: number | null;
  stampId?: number | null;
  redemptionId?: number | null;

  type: LoyaltyReviewCaseType;

  reason: string;

  correctedEligibleAmount: number;
  fullyRefunded: boolean;

  programVersion: number;

  actorUserId?: number | null;

  now: Date;
};

export type PreparedLoyaltyReviewCase = {
  programId: number;

  memberId: number | null;
  saleId: number;

  rewardId: number | null;
  stampId: number | null;
  redemptionId: number | null;

  type: LoyaltyReviewCaseType;
  status: "PENDING";

  reason: string;

  metadata: {
    correctedEligibleAmount: number;
    fullyRefunded: boolean;
  };

  programVersion: number;

  createdByUserId: number | null;

  idempotencyKey: string;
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

// Prepare an administrative review case without
// modifying database records.
//
// This function does not authorize financial refunds,
// resolve review cases or adjust loyalty balances.

export function prepareLoyaltyReviewCase(
  input: LoyaltyReviewCaseInput,
): PreparedLoyaltyReviewCase {
  const {
    memberId,
    saleId,
    type,
    correctedEligibleAmount,
    fullyRefunded,
    programVersion,
    now,
  } = input;

  const rewardId = input.rewardId ?? null;
  const stampId = input.stampId ?? null;
  const redemptionId = input.redemptionId ?? null;
  const actorUserId = input.actorUserId ?? null;

  if (!LOYALTY_REVIEW_CASE_TYPES.includes(type)) {
    throw new Error("LOYALTY_INVALID_REVIEW_CASE_TYPE");
  }

  if (!isValidId(saleId)) {
    throw new Error("LOYALTY_INVALID_REVIEW_SALE_ID");
  }

  if (memberId !== null && !isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_REVIEW_MEMBER_ID");
  }

  for (const id of [rewardId, stampId, redemptionId]) {
    if (id !== null && !isValidId(id)) {
      throw new Error("LOYALTY_INVALID_REVIEW_REFERENCE_ID");
    }
  }

  if (actorUserId !== null && !isValidId(actorUserId)) {
    throw new Error("LOYALTY_INVALID_REVIEW_ACTOR_ID");
  }

  if (!isValidId(programVersion)) {
    throw new Error("LOYALTY_INVALID_PROGRAM_VERSION");
  }

  if (!isValidDate(now)) {
    throw new Error("LOYALTY_INVALID_REVIEW_TIMESTAMP");
  }

  if (typeof input.reason !== "string") {
    throw new Error("LOYALTY_INVALID_REVIEW_REASON");
  }

  const reason = input.reason.trim();

  if (reason.length === 0 || reason.length > 500) {
    throw new Error("LOYALTY_INVALID_REVIEW_REASON");
  }

  if (
    !isValidMoney(correctedEligibleAmount) ||
    typeof fullyRefunded !== "boolean" ||
    (fullyRefunded && correctedEligibleAmount !== 0)
  ) {
    throw new Error("LOYALTY_INVALID_REVIEW_FINANCIAL_CONTEXT");
  }

  // Only ambiguous customer attribution may
  // be recorded without an identified member.

  if (
    memberId === null &&
    (type !== "AMBIGUOUS_CUSTOMER_ATTRIBUTION" ||
      rewardId !== null ||
      stampId !== null ||
      redemptionId !== null)
  ) {
    throw new Error("LOYALTY_REVIEW_MEMBER_REQUIRED");
  }

  // Validate category-specific references.

  switch (type) {
    case "REDEEMED_REWARD_INVALIDATED": {
      if (rewardId === null || stampId === null || redemptionId === null) {
        throw new Error("LOYALTY_REVIEW_REWARD_REFERENCES_REQUIRED");
      }

      break;
    }

    case "REDEEMED_REFERRAL_INVALIDATED": {
      if (rewardId === null || stampId !== null || redemptionId === null) {
        throw new Error("LOYALTY_REVIEW_REFERRAL_REFERENCES_REQUIRED");
      }

      break;
    }

    case "PARTIAL_REFUND": {
      if (fullyRefunded || rewardId === null || redemptionId === null) {
        throw new Error("LOYALTY_INVALID_PARTIAL_REFUND_REVIEW");
      }

      break;
    }

    case "WELCOME_REFUND_VERIFICATION": {
      if (!fullyRefunded || rewardId === null || redemptionId === null) {
        throw new Error("LOYALTY_INVALID_WELCOME_REFUND_REVIEW");
      }

      break;
    }

    case "REWARD_RESTORATION_BLOCKED": {
      if (!fullyRefunded || rewardId === null || redemptionId === null) {
        throw new Error("LOYALTY_RESTORATION_REFERENCES_REQUIRED");
      }

      break;
    }

    case "MANUAL_STAMP_REVIEW": {
      if (stampId === null) {
        throw new Error("LOYALTY_REVIEW_STAMP_REQUIRED");
      }

      break;
    }

    case "INCONSISTENT_ACTIVITY":
    case "AMBIGUOUS_CUSTOMER_ATTRIBUTION":
      break;
  }

  // The same logical correction produces the
  // same review identifier on repeated requests.
  //
  // Processing timestamps and staff identities
  // are intentionally excluded from this key.
  //
  // Different correction amounts or affected
  // records may produce separate review cases.

  const idempotencyKey = [
    "loyalty-review",
    type,
    memberId ?? "unknown",
    saleId,
    rewardId ?? "none",
    stampId ?? "none",
    redemptionId ?? "none",
    correctedEligibleAmount,
    fullyRefunded ? "full" : "partial",
  ].join(":");

  if (idempotencyKey.length > 255) {
    throw new Error("LOYALTY_INVALID_REVIEW_IDEMPOTENCY_KEY");
  }

  return {
    programId: 1,

    memberId,
    saleId,

    rewardId,
    stampId,
    redemptionId,

    type,
    status: "PENDING",

    reason,

    metadata: {
      correctedEligibleAmount,
      fullyRefunded,
    },

    programVersion,

    createdByUserId: actorUserId,

    idempotencyKey,
  };
}
