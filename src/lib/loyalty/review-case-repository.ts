import { isDeepStrictEqual } from "node:util";
import type { Prisma, LoyaltyReviewCase } from "@/generated/prisma/client";
import {
  prepareLoyaltyReviewCase,
  type LoyaltyReviewCaseInput,
  type PreparedLoyaltyReviewCase,
} from "./review-case-validation";
import { appendLoyaltyAudit } from "./audit-repository";
import { scheduleOptionalLoyaltyWalletSync } from "./wallet-sync-safety";

export type LoyaltyReviewCaseWriteResult = {
  record: LoyaltyReviewCase;
  duplicate: boolean;
};

function isSameReviewCase(
  existing: LoyaltyReviewCase,
  prepared: PreparedLoyaltyReviewCase,
): boolean {
  return (
    existing.programId === prepared.programId &&
    existing.memberId === prepared.memberId &&
    existing.saleId === prepared.saleId &&
    existing.rewardId === prepared.rewardId &&
    existing.stampId === prepared.stampId &&
    existing.redemptionId === prepared.redemptionId &&
    existing.type === prepared.type &&
    existing.idempotencyKey === prepared.idempotencyKey &&
    isDeepStrictEqual(existing.metadata, prepared.metadata)
  );
}

// Verify database references before creating
// a persistent administrative review case.
//
// The triggering sale and the affected redemption
// may be different sales when an earlier stamp
// contributed to a subsequently redeemed reward.

export async function verifyExistingReviewAudit(
  tx: Prisma.TransactionClient,
  record: LoyaltyReviewCase,
  prepared: PreparedLoyaltyReviewCase,
): Promise<void> {
  const idempotencyKey = `loyalty-audit:review-required:${record.id}`;

  const audit = await tx.loyaltyAuditLog.findUnique({
    where: {
      idempotencyKey,
    },
  });

  if (!audit) {
    throw new Error("LOYALTY_REVIEW_CASE_AUDIT_NOT_FOUND");
  }

  if (
    audit.programId !== record.programId ||
    audit.memberId !== record.memberId ||
    audit.action !== "REVIEW_REQUIRED" ||
    audit.actorUserId !== record.createdByUserId ||
    audit.entityType !== "LoyaltyReviewCase" ||
    audit.entityId !== record.id ||
    audit.idempotencyKey !== idempotencyKey ||
    audit.reason !== record.reason ||
    audit.programVersion !== record.programVersion ||
    audit.description !==
      "Caso de fidelización pendiente de revisión administrativa." ||
    audit.previousState !== null ||
    !isDeepStrictEqual(audit.newState, {
      status: "PENDING",
      type: record.type,
    }) ||
    !isDeepStrictEqual(audit.metadata, {
      saleId: record.saleId,
      rewardId: record.rewardId,
      stampId: record.stampId,
      redemptionId: record.redemptionId,
      correctedEligibleAmount: prepared.metadata.correctedEligibleAmount,
      fullyRefunded: prepared.metadata.fullyRefunded,
    })
  ) {
    throw new Error("LOYALTY_REVIEW_CASE_AUDIT_MISMATCH");
  }
}

async function validateReviewReferences(
  tx: Prisma.TransactionClient,
  prepared: PreparedLoyaltyReviewCase,
): Promise<void> {
  const { memberId, saleId, rewardId, stampId, redemptionId, type } = prepared;

  const program = await tx.loyaltyProgram.findUnique({
    where: {
      id: prepared.programId,
    },
    select: {
      id: true,
      version: true,
    },
  });

  if (!program || program.id !== prepared.programId) {
    throw new Error("LOYALTY_REVIEW_PROGRAM_NOT_FOUND");
  }

  if (program.version !== prepared.programVersion) {
    throw new Error("LOYALTY_REVIEW_PROGRAM_VERSION_MISMATCH");
  }

  const sale = await tx.sale.findUnique({
    where: {
      id: saleId,
    },
    select: {
      id: true,
    },
  });

  if (!sale || sale.id !== saleId) {
    throw new Error("LOYALTY_REVIEW_SALE_NOT_FOUND");
  }

  if (memberId === null) {
    // Preparation already verified that only
    // ambiguous attribution permits this case.
    return;
  }

  const member = await tx.loyaltyMember.findUnique({
    where: {
      id: memberId,
    },
    select: {
      id: true,
      customerId: true,
    },
  });

  if (!member || member.id !== memberId) {
    throw new Error("LOYALTY_REVIEW_MEMBER_NOT_FOUND");
  }

  // Confirm the triggering sale is associated
  // with the affected customer's account.
  //
  // This establishes association, not final
  // financial attribution in shared checkouts.

  const referralInvalidation = type === "REDEEMED_REFERRAL_INVALIDATED";
  const associatedSale = await tx.sale.findFirst({
    where: {
      id: saleId,

      ...(referralInvalidation
        ? { qualifyingReferral: { referrerMemberId: memberId, rewardId } }
        : {
            OR: [
              {
                saleAppointments: {
                  some: { appointment: { customerId: member.customerId } },
                },
              },
              {
                lineItems: {
                  some: { appointment: { customerId: member.customerId } },
                },
              },
            ],
          }),
    },
    select: {
      id: true,
    },
  });

  if (!associatedSale || associatedSale.id !== saleId) {
    throw new Error("LOYALTY_REVIEW_SALE_MEMBER_MISMATCH");
  }

  if (rewardId !== null) {
    const reward = await tx.loyaltyReward.findUnique({
      where: {
        id_memberId: {
          id: rewardId,
          memberId,
        },
      },
      select: {
        id: true,
        memberId: true,
        type: true,
        status: true,
      },
    });

    if (!reward || reward.id !== rewardId || reward.memberId !== memberId) {
      throw new Error("LOYALTY_REVIEW_REWARD_MISMATCH");
    }

    if (referralInvalidation && (reward.type !== "REFERRAL" || reward.status !== "REDEEMED")) {
      throw new Error("LOYALTY_REVIEW_EXPECTED_REDEEMED_REFERRAL");
    }

    if (type === "WELCOME_REFUND_VERIFICATION" && reward.type !== "WELCOME") {
      throw new Error("LOYALTY_REVIEW_EXPECTED_WELCOME_REWARD");
    }

    if (
      type === "REDEEMED_REWARD_INVALIDATED" &&
      (reward.type !== "VISIT_MILESTONE" || reward.status !== "REDEEMED")
    ) {
      throw new Error("LOYALTY_REVIEW_EXPECTED_REDEEMED_MILESTONE");
    }
  }

  if (stampId !== null) {
    const stamp = await tx.loyaltyStamp.findUnique({
      where: {
        id_memberId: {
          id: stampId,
          memberId,
        },
      },
      select: {
        id: true,
        memberId: true,
        saleId: true,
        rewardId: true,
        source: true,
      },
    });

    if (!stamp || stamp.id !== stampId || stamp.memberId !== memberId) {
      throw new Error("LOYALTY_REVIEW_STAMP_MISMATCH");
    }

    if (
      stamp.saleId !== saleId &&
      !(type === "MANUAL_STAMP_REVIEW" && stamp.saleId === null)
    ) {
      throw new Error("LOYALTY_REVIEW_STAMP_SALE_MISMATCH");
    }

    if (type === "REDEEMED_REWARD_INVALIDATED" && stamp.rewardId !== rewardId) {
      throw new Error("LOYALTY_REVIEW_STAMP_REWARD_MISMATCH");
    }

    if (
      type === "MANUAL_STAMP_REVIEW" &&
      stamp.source !== "MANUAL_ADJUSTMENT"
    ) {
      throw new Error("LOYALTY_REVIEW_EXPECTED_MANUAL_STAMP");
    }
  }

  if (redemptionId !== null) {
    const redemption = await tx.loyaltyRedemption.findUnique({
      where: {
        id_memberId: {
          id: redemptionId,
          memberId,
        },
      },
      select: {
        id: true,
        memberId: true,
        rewardId: true,
        saleId: true,
        status: true,
      },
    });

    if (
      !redemption ||
      redemption.id !== redemptionId ||
      redemption.memberId !== memberId
    ) {
      throw new Error("LOYALTY_REVIEW_REDEMPTION_MISMATCH");
    }

    if (rewardId !== null && redemption.rewardId !== rewardId) {
      throw new Error("LOYALTY_REVIEW_REDEMPTION_REWARD_MISMATCH");
    }

    if (
      !referralInvalidation && type !== "REDEEMED_REWARD_INVALIDATED" &&
      redemption.saleId !== saleId
    ) {
      throw new Error("LOYALTY_REVIEW_REDEMPTION_SALE_MISMATCH");
    }

    if (
      (referralInvalidation || type === "REDEEMED_REWARD_INVALIDATED") &&
      redemption.status !== "COMPLETED" &&
      redemption.status !== "REQUIRES_REVIEW"
    ) {
      throw new Error("LOYALTY_REVIEW_EXPECTED_EFFECTIVE_REDEMPTION");
    }
  }
}

// Persist an administrative review case.
//
// Required preconditions:
// - Caller is an authenticated, authorized
//   internal service or staff operation.
// - Program and applicable membership locks
//   are already held.
// - Correction context is generated server-side.
//
// If a previous correction transaction rolled
// back, call this service in a new transaction
// after revalidating the current database state.
//
// Review creation does not authorize refunds,
// modify commissions or adjust loyalty balances.

export async function recordLoyaltyReviewCase(
  tx: Prisma.TransactionClient,
  input: LoyaltyReviewCaseInput,
): Promise<LoyaltyReviewCaseWriteResult> {
  const prepared = prepareLoyaltyReviewCase(input);

  // Authorize the current actor even when
  // returning a previously recorded case.

  if (prepared.createdByUserId !== null) {
    const actor = await tx.user.findUnique({
      where: {
        id: prepared.createdByUserId,
      },
      select: {
        id: true,
        role: true,
        active: true,
      },
    });

    if (
      !actor ||
      actor.id !== prepared.createdByUserId ||
      !actor.active ||
      (actor.role !== "OWNER" && actor.role !== "RECEPTIONIST")
    ) {
      throw new Error("LOYALTY_REVIEW_ACTOR_NOT_AUTHORIZED");
    }
  }

  const existing = await tx.loyaltyReviewCase.findUnique({
    where: {
      idempotencyKey: prepared.idempotencyKey,
    },
  });

  if (existing) {
    if (!isSameReviewCase(existing, prepared)) {
      throw new Error("LOYALTY_REVIEW_CASE_IDEMPOTENCY_CONFLICT");
    }

    // Preserve the original case, including its
    // original explanation, actor and resolution.
    // Never reopen a closed case during a retry.

    await verifyExistingReviewAudit(tx, existing, prepared);

    return {
      record: existing,
      duplicate: true,
    };
  }

  await validateReviewReferences(tx, prepared);

  const record = await tx.loyaltyReviewCase.create({
    data: prepared,
  });

  if (
    !isSameReviewCase(record, prepared) ||
    record.status !== "PENDING" ||
    record.reason !== prepared.reason ||
    record.programVersion !== prepared.programVersion ||
    record.createdByUserId !== prepared.createdByUserId ||
    record.resolvedAt !== null ||
    record.resolvedByUserId !== null ||
    record.resolutionNote !== null
  ) {
    throw new Error("LOYALTY_REVIEW_CASE_WRITE_MISMATCH");
  }

  const audit = await appendLoyaltyAudit(tx, {
    memberId: record.memberId,

    action: "REVIEW_REQUIRED",

    actorUserId: record.createdByUserId,

    entityType: "LoyaltyReviewCase",
    entityId: record.id,

    description: "Caso de fidelización pendiente de revisión administrativa.",

    reason: record.reason,

    newState: {
      status: "PENDING",
      type: record.type,
    },

    metadata: {
      saleId: record.saleId,
      rewardId: record.rewardId,
      stampId: record.stampId,
      redemptionId: record.redemptionId,

      correctedEligibleAmount: prepared.metadata.correctedEligibleAmount,

      fullyRefunded: prepared.metadata.fullyRefunded,
    },

    programVersion: record.programVersion,

    idempotencyKey: `loyalty-audit:review-required:${record.id}`,
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_REVIEW_CASE_AUDIT_CONFLICT");
  }

  // A new administrative review may restrict available benefits.
  // Only synchronize passes belonging to an attributed member.
  if (record.memberId !== null) {
    await scheduleOptionalLoyaltyWalletSync(tx, {
      memberId: record.memberId,
      now: record.createdAt,
    });
  }

  return {
    record,
    duplicate: false,
  };
}
