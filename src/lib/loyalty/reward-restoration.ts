import { loadReferralRefundImpact } from "@/lib/refunds/loyalty-evidence";
import type {
  Prisma,
  LoyaltyReward,
  LoyaltyRedemption,
} from "@/generated/prisma/client";

import { appendLoyaltyAudit } from "./audit-repository";

import {
  loadLoyaltySaleReviewRestrictions,
} from "./sale-review-restrictions";

import {
  loadLoyaltyReviewRestrictions,
  isLoyaltyRewardRestricted,
} from "./review-restrictions";

import { loadRefundAwareLoyaltyPurchaseHistory } from "./refund-aware-purchase-history";

import {
  getLoyaltyRedemptionKey,
  loadLoyaltyRewardForRedemption,
  loadEffectiveRewardRedemption,
} from "./redemption-repository";

import { validatePreparedLoyaltyRedemption } from "./redemption-persistence";

import { getLoyaltyRedemptionReversalAuditKey } from "./redemption-reversal";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyRewardRestorationInput = {
  memberId: number;
  saleId: number;

  reason: string;
  actorUserId: number;

  programVersion: number;
  now: Date;
};

export type LoyaltyRewardRestorationResult = {
  status:
    | "RESTORED"
    | "EXPIRED"
    | "ALREADY_PROCESSED"
    | "REQUIRES_OWNER_REVIEW";

  reward: LoyaltyReward;
  redemption: LoyaltyRedemption;

  requiresOwnerReview: boolean;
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

export function getLoyaltyRewardRestorationAuditKey(
  redemptionId: number,
): string {
  if (!isValidId(redemptionId)) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_ID");
  }

  return `loyalty-audit:reward-restored:${redemptionId}`;
}

export function getLoyaltyRefundExpirationAuditKey(
  redemptionId: number,
): string {
  if (!isValidId(redemptionId)) {
    throw new Error("LOYALTY_INVALID_REDEMPTION_ID");
  }

  return `loyalty-audit:reward-expired-after-refund:${redemptionId}`;
}

function validateInput(input: LoyaltyRewardRestorationInput): void {
  if (!isValidId(input.memberId) || !isValidId(input.saleId)) {
    throw new Error("LOYALTY_INVALID_REWARD_RESTORATION_IDENTITY");
  }

  if (!isValidId(input.actorUserId)) {
    throw new Error("LOYALTY_INVALID_ACTOR_ID");
  }

  if (!isValidId(input.programVersion)) {
    throw new Error("LOYALTY_INVALID_PROGRAM_VERSION");
  }

  if (!isValidDate(input.now)) {
    throw new Error("LOYALTY_INVALID_REWARD_RESTORATION_TIMESTAMP");
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 500
  ) {
    throw new Error("LOYALTY_INVALID_REWARD_RESTORATION_REASON");
  }
}

// Resolve a redeemed reward following an
// authorized full refund.
//
// Required preconditions:
// - Program and membership locks are held.
// - Refund and staff authorization are verified.
// - The original redemption has been reversed.
// - Associated qualifying activity has been corrected.
// - All operations occur in the same transaction.
//
// The caller must not commit unresolved review cases
// without an explicit persistent review workflow.
export async function restoreLoyaltyRedeemedReward(
  tx: Prisma.TransactionClient,
  input: LoyaltyRewardRestorationInput,
): Promise<LoyaltyRewardRestorationResult> {
  validateInput(input);

  const { memberId, saleId, actorUserId, programVersion, now } = input;

  const reason = input.reason.trim();

  const redemption = await tx.loyaltyRedemption.findUnique({
    where: {
      saleId,
    },
  });

  if (
    !redemption ||
    !isValidId(redemption.id) ||
    !isValidId(redemption.rewardId) ||
    redemption.memberId !== memberId ||
    redemption.saleId !== saleId ||
    redemption.idempotencyKey !== getLoyaltyRedemptionKey(saleId)
  ) {
    throw new Error("LOYALTY_REWARD_RESTORATION_REDEMPTION_NOT_FOUND");
  }

  // Only a completed full-refund reversal can
  // authorize restoration of the original reward.
  if (
    redemption.status !== "REVERSED" ||
    redemption.reversedAt === null ||
    !isValidDate(redemption.reversedAt) ||
    !isValidDate(redemption.redeemedAt) ||
    redemption.reversedAt < redemption.redeemedAt ||
    redemption.reversedAt > now ||
    !redemption.reversalReason?.trim() ||
    redemption.reviewReason !== null
  ) {
    throw new Error("LOYALTY_REDEMPTION_NOT_ELIGIBLE_FOR_RESTORATION");
  }

  const member = await tx.loyaltyMember.findUnique({
    where: {
      id: memberId,
    },
    select: {
      id: true,
      customerId: true,
      status: true,
    },
  });

  if (!member || member.id !== memberId || !isValidId(member.customerId)) {
    throw new Error("LOYALTY_REWARD_RESTORATION_MEMBER_NOT_FOUND");
  }

  const reward = await loadLoyaltyRewardForRedemption(
    tx,
    redemption.rewardId,
    memberId,
  );

  if (
    !reward ||
    reward.id !== redemption.rewardId ||
    reward.memberId !== memberId
  ) {
    throw new Error("LOYALTY_REWARD_RESTORATION_REWARD_NOT_FOUND");
  }

  if (
    reward.type !== "WELCOME" &&
    reward.type !== "VISIT_MILESTONE" &&
    reward.type !== "BIRTHDAY" &&
    reward.type !== "REFERRAL"
  ) {
    throw new Error("LOYALTY_INVALID_RESTORATION_REWARD_TYPE");
  }

  // Revalidate the original immutable
  // financial redemption snapshot.
  validatePreparedLoyaltyRedemption(
    {
      saleId,

      recordedByUserId: redemption.recordedByUserId,

      redeemedAt: redemption.redeemedAt,

      preview: {
        memberId,
        customerId: member.customerId,

        rewardId: reward.id,
        rewardType: reward.type,

        eligibleSubtotal: redemption.eligibleSubtotal,

        discountPercent: redemption.discountPercent,

        maximumDiscount: redemption.maximumDiscount,

        minimumPurchase: redemption.minimumPurchase,

        discountAmount: redemption.discountAmount,

        finalEligibleAmount: redemption.finalEligibleAmount,

        protectedCommissionBaseAmount: redemption.protectedCommissionBaseAmount,

        rewardExpiresAt: redemption.rewardExpiresAt,

        redemptionDate: redemption.redemptionDate,

        programVersion: redemption.programVersion,

        rewardProgramVersion: reward.programVersion,
      },
    },
    reward,
  );

  // Confirm the original full-refund reversal
  // was permanently recorded.
  const reversalAudit = await tx.loyaltyAuditLog.findUnique({
    where: {
      idempotencyKey: getLoyaltyRedemptionReversalAuditKey(redemption.id),
    },
  });

  if (
    !reversalAudit ||
    reversalAudit.action !== "REDEMPTION_REVERSED" ||
    reversalAudit.memberId !== memberId ||
    reversalAudit.entityType !== "LoyaltyRedemption" ||
    reversalAudit.entityId !== redemption.id
  ) {
    throw new Error("LOYALTY_REWARD_RESTORATION_MISSING_REVERSAL_AUDIT");
  }

  const reversalState = reversalAudit.newState as Record<
    string,
    unknown
  > | null;

  const reversalMetadata = reversalAudit.metadata as Record<
    string,
    unknown
  > | null;

  if (
    reversalState?.status !== "REVERSED" ||
    reversalState?.fullyRefunded !== true ||
    reversalState?.correctedEligibleAmount !== 0 ||
    reversalState?.reversedAt !== redemption.reversedAt.toISOString() ||
    reversalMetadata?.saleId !== saleId ||
    reversalMetadata?.rewardId !== reward.id
  ) {
    throw new Error("LOYALTY_INVALID_RESTORATION_REVERSAL_AUDIT");
  }

  const restorationKey = getLoyaltyRewardRestorationAuditKey(redemption.id);

  const expirationKey = getLoyaltyRefundExpirationAuditKey(redemption.id);

  // Detect an already resolved reversal before
  // inspecting the reward's current lifecycle.
  //
  // The reward may have been legitimately
  // redeemed again since the previous restoration.
  const previousResolution = await tx.loyaltyAuditLog.findMany({
    where: {
      idempotencyKey: {
        in: [restorationKey, expirationKey],
      },
    },
  });

  if (previousResolution.length > 1) {
    throw new Error("LOYALTY_CONFLICTING_REWARD_RESTORATION_HISTORY");
  }

  if (previousResolution.length === 1) {
    const audit = previousResolution[0];

    const expectedAction =
      audit.idempotencyKey === restorationKey
        ? "REWARD_RESTORED"
        : "REWARD_EXPIRED";

    const metadata = audit.metadata as Record<string, unknown> | null;

    if (
      (audit.idempotencyKey !== restorationKey &&
        audit.idempotencyKey !== expirationKey) ||
      audit.action !== expectedAction ||
      audit.memberId !== memberId ||
      audit.entityType !== "LoyaltyReward" ||
      audit.entityId !== reward.id ||
      metadata?.redemptionId !== redemption.id ||
      metadata?.saleId !== saleId
    ) {
      throw new Error("LOYALTY_INVALID_REWARD_RESTORATION_HISTORY");
    }

    return {
      status: "ALREADY_PROCESSED",
      reward,
      redemption,
      requiresOwnerReview: false,
      reviewReason: null,
    };
  }

  const effectiveRedemption = await loadEffectiveRewardRedemption(
    tx,
    reward.id,
    memberId,
  );

  if (effectiveRedemption) {
    throw new Error("LOYALTY_REWARD_RESTORATION_EFFECTIVE_REDEMPTION");
  }

  if (
    reward.status !== "REDEEMED" ||
    reward.redeemedAt === null ||
    !isValidDate(reward.redeemedAt) ||
    reward.redeemedAt.getTime() !== redemption.redeemedAt.getTime() ||
    reward.expiredAt !== null ||
    reward.revokedAt !== null
  ) {
    throw new Error("LOYALTY_INCONSISTENT_RESTORATION_REWARD");
  }

  function requireOwnerReview(
    reviewReason: string,
  ): LoyaltyRewardRestorationResult {
    return {
      status: "REQUIRES_OWNER_REVIEW",
      reward: reward!,
      redemption: redemption!,
      requiresOwnerReview: true,
      reviewReason,
    };
  }

  // Do not automatically restore or resolve
  // rewards affected by pending administrative cases.

  const restrictions = await loadLoyaltyReviewRestrictions(tx, {
    memberId,
    saleId,
  });

  if (
    isLoyaltyRewardRestricted(restrictions, reward.id) ||
    restrictions.restrictedRedemptionIds.includes(redemption.id) ||
    (
      reward.type === "WELCOME" &&
      restrictions.blockWelcomeIssuance
    )
  ) {
    return requireOwnerReview(
      "PENDING_ADMINISTRATIVE_REVIEW",
    );
  }

  if (reward.type === "REFERRAL") {
    const referral = await tx.loyaltyReferral.findUnique({
      where: { rewardId: reward.id },
      select: { qualifyingSaleId: true, referredMemberId: true },
    });
    if (!referral?.qualifyingSaleId) {
      return requireOwnerReview("REFERRAL_QUALIFYING_SALE_REQUIRED");
    }
    if (await loadReferralRefundImpact(tx, referral.qualifyingSaleId, referral.referredMemberId)) {
      return requireOwnerReview("REFERRAL_QUALIFYING_PURCHASE_REFUNDED");
    }
  }

  const expired = now >= reward.expiresAt;

  // Expired rewards never return to AVAILABLE.
  // Their original expiration remains unchanged.
  if (!expired) {
    if (member.status !== "ACTIVE") {
      return requireOwnerReview("MEMBER_NOT_ACTIVE");
    }

    // Welcome eligibility must be established
    // using refund-aware customer purchase history.
    //
    // Automatic welcome restoration remains
    // disabled until that policy is implemented.
    if (reward.type === "WELCOME") {
      const eligibility =
        await loadRefundAwareLoyaltyPurchaseHistory(tx, {
          memberId,
          customerId: member.customerId,
          refundedSaleId: saleId,
          now,
        });

      if (eligibility.status !== "ELIGIBLE_AFTER_REFUND") {
        return requireOwnerReview(
          eligibility.reviewReason ??
            "WELCOME_RESTORATION_ELIGIBILITY_REQUIRED",
        );
      }

      // Loyalty reversal evidence does not independently
      // establish that the customer's payment was refunded.
      // Keep automatic restoration disabled until the
      // financial refund workflow is implemented.
      return requireOwnerReview(
        "WELCOME_FINANCIAL_REFUND_VERIFICATION_REQUIRED",
      );
    }

    if (!isValidId(reward.requiredStamps)) {
      throw new Error("LOYALTY_INVALID_RESTORATION_STAMP_COUNT");
    }

    const stamps = await tx.loyaltyStamp.findMany({
      where: {
        rewardId: reward.id,
      },
      orderBy: {
        id: "asc",
      },
    });

    if (stamps.length !== reward.requiredStamps) {
      return requireOwnerReview("MILESTONE_STAMP_COUNT_MISMATCH");
    }

    const saleRestrictions =
      await loadLoyaltySaleReviewRestrictions(tx, {
        saleIds: stamps.flatMap((stamp) =>
          stamp.saleId === null ? [] : [stamp.saleId],
        ),
      });

    if (saleRestrictions.requiresOwnerReview) {
      return requireOwnerReview(
        "MILESTONE_HISTORICAL_SALE_PENDING_REVIEW",
      );
    }

    const seenStampIds = new Set<number>();
    const seenVisitDates = new Set<string>();

    for (const stamp of stamps) {
      if (
        !isValidId(stamp.id) ||
        stamp.memberId !== memberId ||
        stamp.rewardId !== reward.id ||
        seenStampIds.has(stamp.id) ||
        seenVisitDates.has(stamp.visitDate)
      ) {
        throw new Error("LOYALTY_INVALID_RESTORATION_STAMP_IDENTITY");
      }

      if (
        restrictions.restrictedStampIds.includes(stamp.id)
      ) {
        return requireOwnerReview(
          "MILESTONE_STAMP_PENDING_REVIEW",
        );
      }

      seenStampIds.add(stamp.id);
      seenVisitDates.add(stamp.visitDate);

      if (
        stamp.status !== "CONSUMED" ||
        stamp.reversedAt !== null ||
        stamp.expiredAt !== null
      ) {
        return requireOwnerReview("MILESTONE_STAMP_INVALIDATED");
      }

      if (
        !isValidDate(stamp.earnedAt) ||
        !isValidDate(stamp.issuedAt) ||
        stamp.consumedAt === null ||
        !isValidDate(stamp.consumedAt) ||
        stamp.earnedAt > stamp.issuedAt ||
        stamp.issuedAt > stamp.consumedAt ||
        stamp.earnedAt > reward.earnedAt ||
        stamp.consumedAt < reward.issuedAt ||
        stamp.consumedAt > redemption.redeemedAt
      ) {
        throw new Error("LOYALTY_INVALID_RESTORATION_STAMP_HISTORY");
      }

      if (stamp.source === "MANUAL_ADJUSTMENT") {
        return requireOwnerReview("MANUAL_STAMP_REQUIRES_REVIEW");
      }

      if (stamp.saleId === null || !isValidId(stamp.saleId)) {
        return requireOwnerReview("MILESTONE_STAMP_MISSING_SALE");
      }

      const visit = await tx.loyaltyQualifyingVisit.findUnique({
        where: {
          memberId_saleId: {
            memberId,
            saleId: stamp.saleId,
          },
        },
      });

      if (
        !visit ||
        visit.memberId !== memberId ||
        visit.saleId !== stamp.saleId ||
        visit.status !== "QUALIFIED" ||
        !visit.stampAwarded ||
        visit.reversedAt !== null ||
        visit.reversalReason !== null ||
        visit.source !== stamp.source ||
        visit.visitDate !== stamp.visitDate ||
        visit.qualifyingAmount !== stamp.qualifyingAmount ||
        visit.minimumQualifyingPurchase !== stamp.minimumQualifyingPurchase ||
        visit.programVersion !== stamp.programVersion ||
        !isValidDate(visit.visitedAt) ||
        visit.visitedAt.getTime() !== stamp.earnedAt.getTime()
      ) {
        return requireOwnerReview("MILESTONE_QUALIFYING_VISIT_INVALIDATED");
      }
    }

    // Verify the exact original milestone stamp set.
    const originalStampIds = stamps
      .map((stamp) => stamp.id)
      .sort((a, b) => a - b);

    const expectedRewardKey =
      `loyalty-milestone:${memberId}:${originalStampIds.join("-")}`;

    if (reward.idempotencyKey !== expectedRewardKey) {
      return requireOwnerReview("MILESTONE_ORIGINAL_STAMP_SET_MISMATCH");
    }
  }

  const finalStatus = expired ? "EXPIRED" : "AVAILABLE";

  // Resolve only mutable lifecycle fields.
  // Never extend the original reward validity.
  const updated = await tx.loyaltyReward.updateMany({
    where: {
      id: reward.id,
      memberId,

      status: "REDEEMED",

      redeemedAt: redemption.redeemedAt,

      expiredAt: null,
      revokedAt: null,

      expiresAt: reward.expiresAt,
    },

    data: {
      status: finalStatus,

      redeemedAt: null,

      expiredAt: expired ? reward.expiresAt : null,

      reason: expired ? "ORIGINAL_VALIDITY_EXPIRED" : null,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_REWARD_RESTORATION_CONFLICT");
  }

  const resolvedReward = await loadLoyaltyRewardForRedemption(
    tx,
    reward.id,
    memberId,
  );

  if (
    !resolvedReward ||
    resolvedReward.id !== reward.id ||
    resolvedReward.memberId !== memberId ||
    resolvedReward.status !== finalStatus ||
    resolvedReward.redeemedAt !== null ||
    resolvedReward.revokedAt !== null ||
    resolvedReward.expiredAt?.getTime() !==
      (expired ? reward.expiresAt.getTime() : undefined) ||
    resolvedReward.reason !== (expired ? "ORIGINAL_VALIDITY_EXPIRED" : null) ||
    resolvedReward.expiresAt.getTime() !== reward.expiresAt.getTime() ||
    resolvedReward.earnedAt.getTime() !== reward.earnedAt.getTime() ||
    resolvedReward.issuedAt.getTime() !== reward.issuedAt.getTime() ||
    resolvedReward.type !== reward.type ||
    resolvedReward.discountPercent !== reward.discountPercent ||
    resolvedReward.maximumDiscount !== reward.maximumDiscount ||
    resolvedReward.minimumPurchase !== reward.minimumPurchase ||
    resolvedReward.protectTechnicianCommissions !==
      reward.protectTechnicianCommissions ||
    resolvedReward.requiredStamps !== reward.requiredStamps ||
    resolvedReward.programVersion !== reward.programVersion ||
    resolvedReward.validityDays !== reward.validityDays ||
    resolvedReward.idempotencyKey !== reward.idempotencyKey
  ) {
    throw new Error("LOYALTY_REWARD_RESTORATION_VERIFICATION_FAILED");
  }

  const audit = await appendLoyaltyAudit(tx, {
    memberId,

    action: expired ? "REWARD_EXPIRED" : "REWARD_RESTORED",

    actorUserId,

    entityType: "LoyaltyReward",
    entityId: reward.id,

    description: expired
      ? "Recompensa no restaurada por vencimiento de su vigencia original."
      : "Recompensa restaurada después de un reembolso total.",

    reason,

    previousState: {
      status: "REDEEMED",

      redeemedAt: redemption.redeemedAt.toISOString(),

      expiresAt: reward.expiresAt.toISOString(),

      discountPercent: reward.discountPercent,

      maximumDiscount: reward.maximumDiscount,

      minimumPurchase: reward.minimumPurchase,

      protectTechnicianCommissions: reward.protectTechnicianCommissions,
    },

    newState: {
      status: finalStatus,

      redeemedAt: null,

      expiredAt: expired ? reward.expiresAt.toISOString() : null,

      expiresAt: reward.expiresAt.toISOString(),

      resolvedAt: now.toISOString(),
    },

    metadata: {
      saleId,

      rewardId: reward.id,
      redemptionId: redemption.id,

      originalProgramVersion: reward.programVersion,

      originalRewardExpiresAt: reward.expiresAt.toISOString(),
    },

    programVersion,

    idempotencyKey: expired ? expirationKey : restorationKey,
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_REWARD_RESTORATION_AUDIT_CONFLICT");
  }

  return {
    status: expired ? "EXPIRED" : "RESTORED",

    reward: resolvedReward,
    redemption,

    requiresOwnerReview: false,
    reviewReason: null,
  };
}
