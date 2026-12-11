import type { Prisma } from "@/generated/prisma/client";
import type { LoyaltyProgramConfig } from "./types";
import { validateLoyaltyConfig } from "./validate-config";
import { loadLoyaltyReversalState } from "./reversal-repository";
import { planLoyaltySaleCorrection } from "./reversals";
import {
  loadLoyaltyReviewRestrictions,
  isLoyaltyRewardRestricted,
} from "./review-restrictions";
import { reverseLoyaltyQualifyingVisit } from "./qualifying-visit-reversal";
import { reverseLoyaltyStamp } from "./stamp-reversal";
import { revokeLoyaltyEarnedReward } from "./reward-revocation";
import { recoverLoyaltyRewardStamps } from "./stamp-recovery";
import { reverseLoyaltyRedemption } from "./redemption-reversal";
import { restoreLoyaltyRedeemedReward } from "./reward-restoration";
import { reconcileLoyaltyMemberActivity } from "./member-activity-reconciliation";
import { scheduleOptionalLoyaltyWalletSync } from "./wallet-sync-safety";
import type { LoyaltyReviewCaseInput } from "./review-case-validation";

export type LoyaltySaleCorrectionTransactionInput = {
  reconcilingRefundSaleId?: number;
  program: LoyaltyProgramConfig;

  memberId: number;
  saleId: number;

  correctedEligibleAmount: number;
  fullyRefunded: boolean;

  reason: string;
  actorUserId: number;

  now: Date;
};

export type LoyaltySaleCorrectionTransactionResult = {
  status: "NO_ACTIVITY" | "UNCHANGED" | "CORRECTED";

  memberId: number;
  saleId: number;

  reversedVisitId: number | null;
  reversedStampId: number | null;

  revokedRewardId: number | null;

  recoveredStampIds: number[];
  expiredStampIds: number[];

  reversedRedemptionId: number | null;
  restoredRewardId: number | null;
  expiredRewardId: number | null;

  activityUpdated: boolean;
};

export class LoyaltyCorrectionReviewRequired extends Error {
  constructor(public readonly review: LoyaltyReviewCaseInput) {
    super(`LOYALTY_CORRECTION_REVIEW_REQUIRED:${review.type}`);

    this.name = "LoyaltyCorrectionReviewRequired";
  }
}

function isValidId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;
}

function validateInput(input: LoyaltySaleCorrectionTransactionInput): void {
  if (!validateLoyaltyConfig(input.program).valid) {
    throw new Error("LOYALTY_INVALID_PROGRAM_CONFIGURATION");
  }

  if (
    !isValidId(input.memberId) ||
    !isValidId(input.saleId) ||
    !isValidId(input.actorUserId)
  ) {
    throw new Error("LOYALTY_INVALID_CORRECTION_IDENTITY");
  }

  if (
    !Number.isSafeInteger(input.correctedEligibleAmount) ||
    input.correctedEligibleAmount < 0 ||
    input.correctedEligibleAmount > 2_147_483_647 ||
    typeof input.fullyRefunded !== "boolean" ||
    (input.fullyRefunded && input.correctedEligibleAmount !== 0)
  ) {
    throw new Error("LOYALTY_INVALID_CORRECTION_AMOUNT");
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 500
  ) {
    throw new Error("LOYALTY_INVALID_CORRECTION_REASON");
  }

  if (!(input.now instanceof Date) || !Number.isFinite(input.now.getTime())) {
    throw new Error("LOYALTY_INVALID_CORRECTION_TIMESTAMP");
  }
}

// Internal transaction composition only.
//
// Required caller preconditions:
//
// 1. Verify authoritative financial correction evidence.
// 2. Verify staff authorization and customer attribution.
// 3. Acquire the program and membership transaction locks.
// 4. Supply the current persisted program configuration.
// 5. Execute inside an atomic database transaction.
//
// Never call directly from untrusted request data.
//
// If review is required, the surrounding transaction
// must roll back before recording the administrative
// case in a separate protected transaction.
//
// This service never modifies sales, payments,
// technician commissions or closed payroll.

export async function applyLoyaltySaleCorrection(
  tx: Prisma.TransactionClient,
  input: LoyaltySaleCorrectionTransactionInput,
): Promise<LoyaltySaleCorrectionTransactionResult> {
  validateInput(input);

  const {
    program,
    memberId,
    saleId,
    correctedEligibleAmount,
    fullyRefunded,
    actorUserId,
    now,
  } = input;

  const reason = input.reason.trim();

  const common = {
    memberId,
    saleId,
    correctedEligibleAmount,
    fullyRefunded,
    reason,
    actorUserId,
    programVersion: program.version,
    now,
  };

  const result: LoyaltySaleCorrectionTransactionResult = {
    status: "NO_ACTIVITY",

    memberId,
    saleId,

    reversedVisitId: null,
    reversedStampId: null,

    revokedRewardId: null,

    recoveredStampIds: [],
    expiredStampIds: [],

    reversedRedemptionId: null,
    restoredRewardId: null,
    expiredRewardId: null,

    activityUpdated: false,
  };

  function requireReview(
    details: Pick<LoyaltyReviewCaseInput, "type" | "reason"> &
      Partial<
        Pick<LoyaltyReviewCaseInput, "rewardId" | "stampId" | "redemptionId">
      >,
  ): never {
    throw new LoyaltyCorrectionReviewRequired({
      ...common,
      ...details,
    });
  }

  const state = await loadLoyaltyReversalState(tx, {
    memberId,
    saleId,
  });

  if (!state.hasLoyaltyActivity) {
    return result;
  }

  result.status = "UNCHANGED";

  const planned = planLoyaltySaleCorrection({
    ...common,

    stamp: state.stamp,
    stampReward: state.stampReward,

    redemption: state.redemption,
    redeemedReward: state.redeemedReward,
  });

  if (!planned.success) {
    requireReview({
      type: "INCONSISTENT_ACTIVITY",
      reason: planned.message,
    });
  }

  const plan = planned.data;

  // A previously recorded administrative case
  // cannot be bypassed by retrying the correction.

  const restrictions = await loadLoyaltyReviewRestrictions(tx, {
    memberId,
    saleId,
    reconcilingRefundSaleId:
      input.reconcilingRefundSaleId === saleId ? saleId : undefined,
  });

  if (
    restrictions.saleRequiresReview ||
    restrictions.blockStampAccumulation ||
    (state.stamp && restrictions.restrictedStampIds.includes(state.stamp.id)) ||
    (state.stampReward &&
      isLoyaltyRewardRestricted(restrictions, state.stampReward.id)) ||
    (state.redeemedReward &&
      isLoyaltyRewardRestricted(restrictions, state.redeemedReward.id))
  ) {
    throw new Error("LOYALTY_CORRECTION_PENDING_ADMINISTRATIVE_REVIEW");
  }

  // Manual stamp corrections require a
  // separately verified administrative workflow.

  if (
    state.stamp?.source === "MANUAL_ADJUSTMENT" &&
    plan.stampAction === "REVERSE"
  ) {
    requireReview({
      type: "MANUAL_STAMP_REVIEW",
      stampId: state.stamp.id,
      reason: "El sello manual requiere revisión administrativa.",
    });
  }

  // A redeemed milestone cannot be automatically
  // invalidated by reversing an earlier purchase.

  if (
    plan.earnedRewardAction === "OWNER_REVIEW" &&
    state.stamp &&
    state.stampReward?.status === "REDEEMED"
  ) {
    const effectiveRedemptions = await tx.loyaltyRedemption.findMany({
      where: {
        memberId,
        rewardId: state.stampReward.id,

        status: {
          in: ["COMPLETED", "REQUIRES_REVIEW"],
        },
      },

      take: 2,
    });

    if (effectiveRedemptions.length !== 1) {
      requireReview({
        type: "INCONSISTENT_ACTIVITY",
        rewardId: state.stampReward.id,
        stampId: state.stamp.id,
        reason: "No se pudo verificar la redención de la recompensa afectada.",
      });
    }

    requireReview({
      type: "REDEEMED_REWARD_INVALIDATED",

      rewardId: state.stampReward.id,
      stampId: state.stamp.id,
      redemptionId: effectiveRedemptions[0].id,

      reason: "La corrección afecta una recompensa previamente redimida.",
    });
  }

  // Partial refunds involving a reward require
  // financial reconciliation before changing loyalty.

  if (
    !fullyRefunded &&
    state.redemption &&
    state.redemption.status !== "REVERSED"
  ) {
    requireReview({
      type: "PARTIAL_REFUND",

      rewardId: state.redemption.rewardId,
      redemptionId: state.redemption.id,

      reason: "El reembolso parcial requiere conciliación de la recompensa.",
    });
  }

  // Welcome rewards cannot be restored solely
  // on the basis of loyalty reversal evidence.

  if (
    fullyRefunded &&
    state.redemption?.status === "COMPLETED" &&
    state.redeemedReward?.type === "WELCOME" &&
    state.redeemedReward.expiresAt > now
  ) {
    requireReview({
      type: "WELCOME_REFUND_VERIFICATION",

      rewardId: state.redeemedReward.id,
      redemptionId: state.redemption.id,

      reason: "La recompensa de bienvenida requiere verificación financiera.",
    });
  }

  if (plan.requiresOwnerReview) {
    requireReview({
      type: "INCONSISTENT_ACTIVITY",

      reason:
        plan.reviewReasons.join(" ").slice(0, 500) ||
        "La corrección requiere revisión administrativa.",
    });
  }

  // Reverse the qualifying visit and its stamp
  // together within the surrounding transaction.

  const visitReversal = await reverseLoyaltyQualifyingVisit(tx, common);

  if (visitReversal.status === "REVERSED") {
    result.reversedVisitId = visitReversal.visit?.id ?? null;
  }

  const stampReversal = await reverseLoyaltyStamp(tx, common);

  if (stampReversal.status === "REVERSED") {
    result.reversedStampId = stampReversal.stamp?.id ?? null;
  }

  // Revoke unused rewards generated by
  // an invalidated original stamp.

  if (
    plan.earnedRewardAction === "REVOKE_AND_RECOVER_STAMPS" &&
    state.stamp &&
    state.stampReward
  ) {
    const revoked = await revokeLoyaltyEarnedReward(tx, {
      memberId,

      rewardId: state.stampReward.id,
      reversedStampId: state.stamp.id,

      reason,
      actorUserId,
      programVersion: program.version,
      now,
    });

    if (revoked.requiresOwnerReview) {
      requireReview({
        type: "INCONSISTENT_ACTIVITY",

        rewardId: state.stampReward.id,
        stampId: state.stamp.id,

        reason: "No se pudo revocar automáticamente la recompensa afectada.",
      });
    }

    if (revoked.status === "REVOKED") {
      result.revokedRewardId = revoked.reward.id;
    }

    if (revoked.stampRecoveryRequired) {
      const recovery = await recoverLoyaltyRewardStamps(tx, {
        program,
        memberId,

        rewardId: revoked.reward.id,

        reason,
        actorUserId,
        now,
      });

      result.recoveredStampIds.push(...recovery.recoveredStampIds);

      result.expiredStampIds.push(...recovery.expiredStampIds);
    }
  }

  // Reverse a fully refunded redemption,
  // then restore or expire the original reward.

  if (plan.redemptionAction === "REVERSE" && state.redemption) {
    const reversed = await reverseLoyaltyRedemption(tx, common);

    if (reversed.requiresOwnerReview) {
      requireReview({
        type: "REWARD_RESTORATION_BLOCKED",

        rewardId: state.redemption.rewardId,
        redemptionId: state.redemption.id,

        reason: "No se pudo reversar automáticamente la redención.",
      });
    }

    if (reversed.status === "REVERSED") {
      result.reversedRedemptionId = reversed.redemption?.id ?? null;
    }

    if (reversed.rewardRestorationRequired) {
      const restored = await restoreLoyaltyRedeemedReward(tx, common);

      if (restored.requiresOwnerReview) {
        requireReview({
          type: "REWARD_RESTORATION_BLOCKED",

          rewardId: state.redemption.rewardId,
          redemptionId: state.redemption.id,

          reason:
            restored.reviewReason ??
            "La restauración requiere revisión administrativa.",
        });
      }

      if (restored.status === "RESTORED") {
        result.restoredRewardId = restored.reward.id;
      }

      if (restored.status === "EXPIRED") {
        result.expiredRewardId = restored.reward.id;
      }
    }
  }

  // Recalculate activity only after qualifying
  // history and reward adjustments are complete.

  if (
    visitReversal.activityRecalculationRequired ||
    result.reversedStampId !== null ||
    result.recoveredStampIds.length > 0
  ) {
    const activity = await reconcileLoyaltyMemberActivity(tx, {
      program,
      memberId,
      now,
    });

    result.activityUpdated = activity.activityUpdated;

    result.expiredStampIds.push(...activity.expiredStampIds);
  }

  result.expiredStampIds = [...new Set(result.expiredStampIds)].sort(
    (a, b) => a - b,
  );

  const changed =
    result.reversedVisitId !== null ||
    result.reversedStampId !== null ||
    result.revokedRewardId !== null ||
    result.reversedRedemptionId !== null ||
    result.restoredRewardId !== null ||
    result.expiredRewardId !== null ||
    result.recoveredStampIds.length > 0 ||
    result.expiredStampIds.length > 0 ||
    result.activityUpdated;

  result.status = changed ? "CORRECTED" : "UNCHANGED";

  // Synchronize Wallet passes after all loyalty corrections
  // and membership activity adjustments are complete.
  if (changed) {
    await scheduleOptionalLoyaltyWalletSync(tx, {
      memberId,
      now,
    });
  }

  return result;
}
