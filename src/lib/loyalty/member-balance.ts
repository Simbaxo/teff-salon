import type { Prisma, LoyaltyReward } from "@/generated/prisma/client";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyMemberProgress,
} from "./types";

import { validateLoyaltyConfig } from "./validate-config";

import {
  calculateStampExpiration,
  isLoyaltyExpired,
  getLoyaltyLocalDate,
} from "./dates";

import {
  loadLoyaltyReviewRestrictions,
  isLoyaltyRewardRestricted,
} from "./review-restrictions";

import {
  loadLoyaltySaleReviewRestrictions,
  isLoyaltySaleRestricted,
} from "./sale-review-restrictions";

import {
  loadAvailableLoyaltyRewards,
  loadEffectiveRewardRedemption,
} from "./redemption-repository";

import { hasRestrictedMilestoneHistory } from "./milestone-redemption-history";

import { loadLoyaltyCustomerPurchaseHistory } from "./customer-purchase-history";

import { loadLatestLoyaltyQualifyingVisit } from "./qualifying-visit-repository";

import { validateLoyaltyDiscountTerms } from "./discounts";

import { isValidLoyaltyCommissionPolicy } from "./commission-policy";

export type LoyaltyMemberBalanceInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  now: Date;
};

export type LoyaltyBalanceReward = {
  id: number;
  type: LoyaltyReward["type"];

  discountPercent: number;
  maximumDiscount: number;
  minimumPurchase: number;
  requiredStamps: number;

  earnedAt: Date;
  expiresAt: Date;

  status: "AVAILABLE" | "REQUIRES_REVIEW" | "NOT_ELIGIBLE";
};

export type LoyaltyMemberBalance = {
  memberId: number;

  programStatus: LoyaltyProgramConfig["status"];
  membershipStatus: LoyaltyMemberRecord["status"];

  progress: LoyaltyMemberProgress;

  recordedAvailableStamps: number;
  restrictedStampCount: number;
  inactivityExpiredStampCount: number;

  rewards: LoyaltyBalanceReward[];

  availableMilestoneRewards: number;
  availableWelcomeRewards: number;
  restrictedRewards: number;

  canViewCard: boolean;
  canEarnStamps: boolean;
  canRedeemRewards: boolean;

  dailyRedemptionLimitReached: boolean;

  milestoneIssuancePending: boolean;
  requiresOwnerReview: boolean;

  minimumQualifyingPurchase: number;

  nextRewardDiscountPercent: number;
  nextRewardMaximumDiscount: number;
  nextRewardMinimumPurchase: number;

  calculatedAt: Date;
};

function isValidId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Read-only balance calculation.
//
// The caller must authenticate the customer or
// authorize the staff member before loading a balance.
//
// The caller must hold the appropriate program and
// membership locks and provide persisted records.
//
// This service never awards, consumes, expires,
// restores or reverses loyalty records.

export async function loadLoyaltyMemberBalance(
  tx: Prisma.TransactionClient,
  input: LoyaltyMemberBalanceInput,
): Promise<LoyaltyMemberBalance> {
  const { program, member, now } = input;

  if (!validateLoyaltyConfig(program).valid) {
    throw new Error("LOYALTY_INVALID_PROGRAM_CONFIGURATION");
  }

  if (!isValidId(member.id) || !isValidId(member.customerId)) {
    throw new Error("LOYALTY_INVALID_BALANCE_MEMBER");
  }

  if (!isValidDate(now)) {
    throw new Error("LOYALTY_INVALID_BALANCE_TIMESTAMP");
  }

  if (
    member.lastQualifyingVisitAt !== null &&
    (!isValidDate(member.lastQualifyingVisitAt) ||
      member.lastQualifyingVisitAt > now)
  ) {
    throw new Error("LOYALTY_INVALID_LAST_QUALIFYING_VISIT");
  }

  const identityVerified =
    member.status === "ACTIVE" &&
    typeof member.verifiedPhone === "string" &&
    /^\+[1-9]\d{7,14}$/.test(member.verifiedPhone) &&
    member.phoneVerifiedAt !== null &&
    isValidDate(member.phoneVerifiedAt) &&
    member.phoneVerifiedAt <= now &&
    isValidDate(member.enrolledAt) &&
    member.enrolledAt <= now &&
    member.termsAcceptedAt !== null &&
    isValidDate(member.termsAcceptedAt) &&
    member.termsAcceptedAt <= now &&
    Boolean(member.termsVersion?.trim()) &&
    member.privacyPolicyAcceptedAt !== null &&
    isValidDate(member.privacyPolicyAcceptedAt) &&
    member.privacyPolicyAcceptedAt <= now &&
    Boolean(member.privacyPolicyVersion?.trim());

  const canViewCard = identityVerified && program.status !== "DRAFT";

  const stampExpirationAt = calculateStampExpiration(
    member.lastQualifyingVisitAt,
    program.stampInactivityDays,
  );

  const balance: LoyaltyMemberBalance = {
    memberId: member.id,

    programStatus: program.status,
    membershipStatus: member.status,

    progress: {
      availableStamps: 0,
      requiredStamps: program.stampsRequired,
      remainingStamps: program.stampsRequired,
      progressPercent: 0,
      availableRewards: 0,

      lastQualifyingVisitAt: member.lastQualifyingVisitAt,

      stampExpirationAt,
    },

    recordedAvailableStamps: 0,
    restrictedStampCount: 0,
    inactivityExpiredStampCount: 0,

    rewards: [],

    availableMilestoneRewards: 0,
    availableWelcomeRewards: 0,
    restrictedRewards: 0,

    canViewCard,

    canEarnStamps: false,
    canRedeemRewards: false,

    dailyRedemptionLimitReached: false,

    milestoneIssuancePending: false,
    requiresOwnerReview: false,

    minimumQualifyingPurchase: program.minimumQualifyingPurchase,

    nextRewardDiscountPercent: program.rewardDiscountPercent,

    nextRewardMaximumDiscount: program.rewardMaximumDiscount,

    nextRewardMinimumPurchase: program.rewardMinimumPurchase,

    calculatedAt: new Date(now.getTime()),
  };

  // Do not expose customer benefits in DRAFT mode
  // or when membership identity is not verified.

  if (!canViewCard) {
    return balance;
  }

  const restrictions = await loadLoyaltyReviewRestrictions(tx, {
    memberId: member.id,
  });

  balance.requiresOwnerReview = restrictions.pendingCaseIds.length > 0;

  const latestVisit = await loadLatestLoyaltyQualifyingVisit(
    tx,
    member.id,
    now,
  );

  const recordedActivity = member.lastQualifyingVisitAt?.getTime() ?? null;

  const actualActivity = latestVisit?.visitedAt.getTime() ?? null;

  const activityConsistent = recordedActivity === actualActivity;

  if (!activityConsistent) {
    balance.requiresOwnerReview = true;
  }

  // Load recorded unused stamps without changing
  // their persisted lifecycle status.

  const stamps = await tx.loyaltyStamp.findMany({
    where: {
      memberId: member.id,
      status: "AVAILABLE",
    },

    orderBy: [{ earnedAt: "asc" }, { id: "asc" }],
  });

  balance.recordedAvailableStamps = stamps.length;

  const saleRestrictions = await loadLoyaltySaleReviewRestrictions(tx, {
    saleIds: stamps.flatMap((stamp) =>
      stamp.saleId === null ? [] : [stamp.saleId],
    ),
  });

  const inactivityExpired =
    stampExpirationAt !== null && isLoyaltyExpired(stampExpirationAt, now);

  const seenStampIds = new Set<number>();
  const seenDates = new Set<string>();

  let availableStamps = 0;

  for (const stamp of stamps) {
    if (
      !isValidId(stamp.id) ||
      stamp.memberId !== member.id ||
      stamp.status !== "AVAILABLE" ||
      stamp.rewardId !== null ||
      stamp.consumedAt !== null ||
      stamp.reversedAt !== null ||
      stamp.expiredAt !== null ||
      !isValidDate(stamp.earnedAt) ||
      !isValidDate(stamp.issuedAt) ||
      stamp.issuedAt < stamp.earnedAt ||
      stamp.issuedAt > now ||
      stamp.visitDate !== getLoyaltyLocalDate(stamp.earnedAt) ||
      seenStampIds.has(stamp.id) ||
      seenDates.has(stamp.visitDate)
    ) {
      throw new Error("LOYALTY_INCONSISTENT_BALANCE_STAMP");
    }

    seenStampIds.add(stamp.id);
    seenDates.add(stamp.visitDate);

    if (
      !activityConsistent ||
      member.lastQualifyingVisitAt === null ||
      stamp.earnedAt > member.lastQualifyingVisitAt ||
      restrictions.blockStampAccumulation ||
      restrictions.blockMilestoneIssuance ||
      restrictions.restrictedStampIds.includes(stamp.id) ||
      stamp.source === "MANUAL_ADJUSTMENT" ||
      stamp.saleId === null ||
      isLoyaltySaleRestricted(saleRestrictions, stamp.saleId)
    ) {
      balance.restrictedStampCount++;
      balance.requiresOwnerReview = true;

      continue;
    }

    const visit = await tx.loyaltyQualifyingVisit.findUnique({
      where: {
        memberId_saleId: {
          memberId: member.id,
          saleId: stamp.saleId,
        },
      },
    });

    if (
      !visit ||
      visit.memberId !== member.id ||
      visit.saleId !== stamp.saleId ||
      visit.status !== "QUALIFIED" ||
      visit.reversedAt !== null ||
      visit.reversalReason !== null ||
      !visit.stampAwarded ||
      visit.source !== stamp.source ||
      visit.visitDate !== stamp.visitDate ||
      visit.qualifyingAmount !== stamp.qualifyingAmount ||
      visit.minimumQualifyingPurchase !== stamp.minimumQualifyingPurchase ||
      stamp.minimumQualifyingPurchase <= 0 ||
      stamp.qualifyingAmount < stamp.minimumQualifyingPurchase ||
      visit.programVersion !== stamp.programVersion ||
      visit.visitedAt.getTime() !== stamp.earnedAt.getTime()
    ) {
      balance.restrictedStampCount++;
      balance.requiresOwnerReview = true;

      continue;
    }

    if (inactivityExpired) {
      balance.inactivityExpiredStampCount++;
      continue;
    }

    availableStamps++;
  }

  balance.progress.availableStamps = availableStamps;

  balance.progress.remainingStamps = Math.max(
    0,
    program.stampsRequired - availableStamps,
  );

  balance.progress.progressPercent = Math.min(
    100,
    Math.floor((availableStamps / program.stampsRequired) * 100),
  );

  // Five unconsumed stamps may temporarily exist
  // when milestone issuance is pending.
  //
  // Never count a pending milestone as an issued
  // or redeemable reward.

  balance.milestoneIssuancePending = availableStamps >= program.stampsRequired;

  const rewards = await loadAvailableLoyaltyRewards(tx, member.id, now);

  const needsPurchaseHistory = rewards.some(
    (reward) =>
      reward.type === "WELCOME" &&
      !restrictions.blockWelcomeIssuance &&
      !isLoyaltyRewardRestricted(restrictions, reward.id),
  );

  const purchaseHistory = needsPurchaseHistory
    ? await loadLoyaltyCustomerPurchaseHistory(tx, {
        customerId: member.customerId,
      })
    : null;

  for (const reward of rewards) {
    if (
      reward.memberId !== member.id ||
      reward.status !== "AVAILABLE" ||
      !isValidDate(reward.expiresAt) ||
      isLoyaltyExpired(reward.expiresAt, now)
    ) {
      throw new Error("LOYALTY_INCONSISTENT_BALANCE_REWARD");
    }

    const summary: LoyaltyBalanceReward = {
      id: reward.id,
      type: reward.type,

      discountPercent: reward.discountPercent,
      maximumDiscount: reward.maximumDiscount,
      minimumPurchase: reward.minimumPurchase,
      requiredStamps: reward.requiredStamps,

      earnedAt: reward.earnedAt,
      expiresAt: reward.expiresAt,

      status: "AVAILABLE",
    };

    const effectiveRedemption = await loadEffectiveRewardRedemption(
      tx,
      reward.id,
      member.id,
    );

    if (
      effectiveRedemption ||
      !validateLoyaltyDiscountTerms(reward) ||
      !isValidLoyaltyCommissionPolicy(
        reward.type,
        reward.protectTechnicianCommissions,
      ) ||
      isLoyaltyRewardRestricted(restrictions, reward.id) ||
      (reward.type === "WELCOME" && restrictions.blockWelcomeIssuance) ||
      (reward.type === "VISIT_MILESTONE" &&
        (await hasRestrictedMilestoneHistory(
          tx,
          reward,
          restrictions.restrictedStampIds,
        )))
    ) {
      summary.status = "REQUIRES_REVIEW";
    } else if (
      reward.type === "WELCOME" &&
      purchaseHistory?.eligibleForWelcomeReward !== true
    ) {
      summary.status =
        purchaseHistory?.status === "REQUIRES_REVIEW"
          ? "REQUIRES_REVIEW"
          : "NOT_ELIGIBLE";
    }

    if (summary.status === "REQUIRES_REVIEW") {
      balance.restrictedRewards++;
      balance.requiresOwnerReview = true;
    }

    if (summary.status === "AVAILABLE") {
      balance.progress.availableRewards++;

      if (reward.type === "VISIT_MILESTONE") {
        balance.availableMilestoneRewards++;
      }

      if (reward.type === "WELCOME") {
        balance.availableWelcomeRewards++;
      }
    }

    balance.rewards.push(summary);
  }

  // Daily redemption limits affect today's usage,
  // not whether a reward belongs to the customer.

  const dailyRedemptions = await tx.loyaltyRedemption.findMany({
    where: {
      memberId: member.id,

      redemptionDate: getLoyaltyLocalDate(now),

      status: {
        in: ["COMPLETED", "REQUIRES_REVIEW"],
      },
    },

    take: 2,
  });

  if (dailyRedemptions.length > 1) {
    balance.requiresOwnerReview = true;
  }

  balance.dailyRedemptionLimitReached = dailyRedemptions.length > 0;

  balance.canEarnStamps =
    program.status === "ACTIVE" &&
    activityConsistent &&
    !restrictions.blockStampAccumulation;

  balance.canRedeemRewards =
    balance.progress.availableRewards > 0 &&
    !balance.dailyRedemptionLimitReached &&
    !restrictions.blockAllRedemptions;

  return balance;
}
