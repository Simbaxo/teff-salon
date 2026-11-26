import type { Prisma, LoyaltyStamp } from "@/generated/prisma/client";

import { appendLoyaltyAudit } from "./audit-repository";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyStampReversalInput = {
  memberId: number;
  saleId: number;

  correctedEligibleAmount: number;
  fullyRefunded: boolean;

  reason: string;
  actorUserId: number;

  programVersion: number;
  now: Date;
};

export type LoyaltyStampReversalResult = {
  status: "NOT_FOUND" | "PRESERVED" | "REVERSED" | "ALREADY_REVERSED";

  stamp: LoyaltyStamp | null;

  associatedRewardId: number | null;

  rewardEvaluationRequired: boolean;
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

function validateInput(input: LoyaltyStampReversalInput): void {
  if (!isValidId(input.memberId) || !isValidId(input.saleId)) {
    throw new Error("LOYALTY_INVALID_STAMP_REVERSAL_IDENTITY");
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
    throw new Error("LOYALTY_INVALID_STAMP_REVERSAL_AMOUNT");
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 500
  ) {
    throw new Error("LOYALTY_INVALID_STAMP_REVERSAL_REASON");
  }

  if (!isValidDate(input.now)) {
    throw new Error("LOYALTY_INVALID_STAMP_REVERSAL_TIMESTAMP");
  }
}

export function getLoyaltyStampReversalAuditKey(stampId: number): string {
  if (!isValidId(stampId)) {
    throw new Error("LOYALTY_INVALID_STAMP_ID");
  }

  return `loyalty-audit:stamp-reversed:${stampId}`;
}

function validateStampLifecycle(stamp: LoyaltyStamp, now: Date): void {
  if (
    !isValidDate(stamp.earnedAt) ||
    !isValidDate(stamp.issuedAt) ||
    stamp.issuedAt < stamp.earnedAt ||
    now < stamp.issuedAt
  ) {
    throw new Error("LOYALTY_INVALID_STAMP_REVERSAL_TIMESTAMP");
  }

  for (const timestamp of [
    stamp.consumedAt,
    stamp.expiredAt,
    stamp.reversedAt,
  ]) {
    if (
      timestamp !== null &&
      (!isValidDate(timestamp) || timestamp < stamp.issuedAt || timestamp > now)
    ) {
      throw new Error("LOYALTY_INCONSISTENT_STAMP_TIMESTAMPS");
    }
  }

  if (stamp.rewardId !== null && !isValidId(stamp.rewardId)) {
    throw new Error("LOYALTY_INVALID_STAMP_REWARD_ID");
  }

  switch (stamp.status) {
    case "AVAILABLE":
      if (
        stamp.rewardId !== null ||
        stamp.consumedAt !== null ||
        stamp.expiredAt !== null ||
        stamp.reversedAt !== null
      ) {
        throw new Error("LOYALTY_INCONSISTENT_AVAILABLE_STAMP");
      }

      break;

    case "CONSUMED":
      if (
        stamp.rewardId === null ||
        stamp.consumedAt === null ||
        stamp.expiredAt !== null ||
        stamp.reversedAt !== null
      ) {
        throw new Error("LOYALTY_INCONSISTENT_CONSUMED_STAMP");
      }

      break;

    case "EXPIRED":
      if (
        stamp.rewardId !== null ||
        stamp.consumedAt !== null ||
        stamp.expiredAt === null ||
        stamp.reversedAt !== null
      ) {
        throw new Error("LOYALTY_INCONSISTENT_EXPIRED_STAMP");
      }

      break;

    case "REVERSED":
      if (
        stamp.reversedAt === null ||
        !stamp.reason?.trim() ||
        (stamp.rewardId !== null && stamp.consumedAt === null) ||
        (stamp.rewardId === null && stamp.consumedAt !== null) ||
        (stamp.consumedAt !== null && stamp.expiredAt !== null) ||
        (stamp.consumedAt !== null && stamp.reversedAt < stamp.consumedAt) ||
        (stamp.expiredAt !== null && stamp.reversedAt < stamp.expiredAt)
      ) {
        throw new Error("LOYALTY_INCONSISTENT_REVERSED_STAMP");
      }

      break;

    default:
      throw new Error("LOYALTY_INVALID_STAMP_STATUS");
  }
}

// Reverse a stamp without modifying its original
// financial snapshot or deleting its history.
//
// Required preconditions:
// - Program and membership locks are held.
// - Staff authorization has been verified.
// - Corrected revenue is calculated server-side.
// - The complete reversal plan has been evaluated.
// - Associated visit and reward adjustments occur
//   in the same surrounding transaction.
//
// This service does not independently commit.
export async function reverseLoyaltyStamp(
  tx: Prisma.TransactionClient,
  input: LoyaltyStampReversalInput,
): Promise<LoyaltyStampReversalResult> {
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

  const stamp = await tx.loyaltyStamp.findUnique({
    where: {
      memberId_saleId: {
        memberId,
        saleId,
      },
    },
  });

  if (!stamp) {
    return {
      status: "NOT_FOUND",
      stamp: null,
      associatedRewardId: null,
      rewardEvaluationRequired: false,
    };
  }

  if (
    !isValidId(stamp.id) ||
    stamp.memberId !== memberId ||
    stamp.saleId !== saleId
  ) {
    throw new Error("LOYALTY_STAMP_REVERSAL_IDENTITY_MISMATCH");
  }

  // Verify the original financial qualification.
  if (
    !isValidId(stamp.programVersion) ||
    !isValidMoney(stamp.qualifyingAmount) ||
    !isValidMoney(stamp.minimumQualifyingPurchase) ||
    stamp.minimumQualifyingPurchase === 0 ||
    stamp.qualifyingAmount < stamp.minimumQualifyingPurchase
  ) {
    throw new Error("LOYALTY_INVALID_ORIGINAL_STAMP_QUALIFICATION");
  }

  validateStampLifecycle(stamp, now);

  // Repeated requests must never reactivate
  // or overwrite a previously reversed stamp.
  if (stamp.status === "REVERSED") {
    return {
      status: "ALREADY_REVERSED",
      stamp,
      associatedRewardId: stamp.rewardId,
      rewardEvaluationRequired: false,
    };
  }

  // Preserve the qualification threshold
  // originally applied when issuing the stamp.
  const mustReverse =
    fullyRefunded || correctedEligibleAmount < stamp.minimumQualifyingPurchase;

  if (!mustReverse) {
    return {
      status: "PRESERVED",
      stamp,
      associatedRewardId: stamp.rewardId,
      rewardEvaluationRequired: false,
    };
  }

  // Preserve reward links, consumption timestamps
  // and expiration history for audit purposes.
  const updated = await tx.loyaltyStamp.updateMany({
    where: {
      id: stamp.id,
      memberId,
      saleId,

      status: stamp.status,

      rewardId: stamp.rewardId,
      consumedAt: stamp.consumedAt,
      expiredAt: stamp.expiredAt,
      reversedAt: null,
    },

    data: {
      status: "REVERSED",
      reversedAt: now,
      reason,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_STAMP_REVERSAL_CONFLICT");
  }

  // Reload the original stamp after updating.
  const reversedStamp = await tx.loyaltyStamp.findUnique({
    where: {
      memberId_saleId: {
        memberId,
        saleId,
      },
    },
  });

  if (
    !reversedStamp ||
    reversedStamp.id !== stamp.id ||
    reversedStamp.memberId !== memberId ||
    reversedStamp.saleId !== saleId ||
    reversedStamp.status !== "REVERSED" ||
    reversedStamp.reversedAt === null ||
    reversedStamp.reversedAt.getTime() !== now.getTime() ||
    reversedStamp.reason !== reason ||
    reversedStamp.rewardId !== stamp.rewardId ||
    reversedStamp.consumedAt?.getTime() !== stamp.consumedAt?.getTime() ||
    reversedStamp.expiredAt?.getTime() !== stamp.expiredAt?.getTime() ||
    reversedStamp.qualifyingAmount !== stamp.qualifyingAmount ||
    reversedStamp.minimumQualifyingPurchase !==
      stamp.minimumQualifyingPurchase ||
    reversedStamp.programVersion !== stamp.programVersion
  ) {
    throw new Error("LOYALTY_STAMP_REVERSAL_VERIFICATION_FAILED");
  }

  const audit = await appendLoyaltyAudit(tx, {
    memberId,

    action: "STAMP_REVERSED",

    actorUserId,

    entityType: "LoyaltyStamp",
    entityId: stamp.id,

    description: "Sello reversado en TEFF Rewards.",

    reason,

    previousState: {
      status: stamp.status,

      qualifyingAmount: stamp.qualifyingAmount,

      minimumQualifyingPurchase: stamp.minimumQualifyingPurchase,

      rewardId: stamp.rewardId,

      consumedAt: stamp.consumedAt?.toISOString() ?? null,

      expiredAt: stamp.expiredAt?.toISOString() ?? null,

      reversedAt: null,
    },

    newState: {
      status: "REVERSED",

      correctedEligibleAmount,

      fullyRefunded,

      rewardId: stamp.rewardId,

      reversedAt: now.toISOString(),
    },

    metadata: {
      saleId,

      visitDate: stamp.visitDate,

      source: stamp.source,

      originalProgramVersion: stamp.programVersion,
    },

    programVersion,

    idempotencyKey: getLoyaltyStampReversalAuditKey(stamp.id),
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_STAMP_REVERSAL_AUDIT_CONFLICT");
  }

  return {
    status: "REVERSED",
    stamp: reversedStamp,

    associatedRewardId: stamp.rewardId,

    rewardEvaluationRequired: stamp.rewardId !== null,
  };
}
