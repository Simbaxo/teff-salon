import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import { getLoyaltyLocalDate } from "../src/lib/loyalty/dates";

import { calculateLoyaltyPurchase } from "../src/lib/loyalty/purchase-eligibility";

import { evaluateLoyaltyStampEligibility } from "../src/lib/loyalty/stamp-eligibility";

import {
  prepareLoyaltyMilestoneReward,
  prepareLoyaltyWelcomeReward,
  type LoyaltyRewardIssue,
} from "../src/lib/loyalty/reward-issuance";

import { evaluateLoyaltyRedemption } from "../src/lib/loyalty/reward-redemption";

import { calculateLoyaltyCheckoutFinancials } from "../src/lib/loyalty/discounts";

import { planLoyaltySaleCorrection } from "../src/lib/loyalty/reversals";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyStampRecord,
  LoyaltyRewardRecord,
  LoyaltyRedemptionRecord,
  LoyaltyResult,
} from "../src/lib/loyalty/types";

const enrolledAt = new Date("2026-11-01T15:00:00.000Z");

const now = new Date("2026-11-25T15:00:00.000Z");

const program: LoyaltyProgramConfig = {
  id: LOYALTY_PROGRAM_ID,
  ...LOYALTY_DEFAULTS,
  status: "ACTIVE",
  launchedAt: enrolledAt,
  pausedAt: null,
  createdAt: enrolledAt,
  updatedAt: now,
};

const member: LoyaltyMemberRecord = {
  id: 1,
  customerId: 10,
  status: "ACTIVE",
  verifiedPhone: "+573001234567",
  phoneVerifiedAt: enrolledAt,
  enrolledAt,
  enrollmentSource: null,
  enrollmentSourceConsentVersion: null,
  enrollmentSourceConsentAt: null,
  lastQualifyingVisitAt: null,
  termsAcceptedAt: enrolledAt,
  termsVersion: "1.0",
  privacyPolicyAcceptedAt: enrolledAt,
  privacyPolicyVersion: "1.0",
  whatsappConsent: false,
  whatsappConsentUpdatedAt: null,
  appointmentWhatsappPreferencePhone: null,
  appointmentWhatsappConsentAt: null,
  suspendedAt: null,
  suspensionReason: null,
  createdAt: enrolledAt,
  updatedAt: now,
};

function unwrap<T>(result: LoyaltyResult<T>): T {
  if (!result.success) {
    throw new Error(`${result.reason}: ${result.message}`);
  }

  return result.data;
}

function createPurchase(amount: number, loyaltyDiscount = 0) {
  return unwrap(
    calculateLoyaltyPurchase({
      customerId: member.customerId,
      items: [
        {
          itemId: 1,
          itemType: "SERVICE",
          customerId: member.customerId,
          amount,
        },
      ],
      allocatedRegularDiscount: 0,
      allocatedLoyaltyDiscount: loyaltyDiscount,
    }),
  );
}

function evaluateStamp(
  saleId: number,
  amount: number,
  visitAt: Date,
  loyaltyDiscount = 0,
  config = program,
  alreadyEarnedStampForDay = false,
) {
  return evaluateLoyaltyStampEligibility({
    program: config,
    member,
    customerId: member.customerId,
    saleId,
    visitDate: getLoyaltyLocalDate(visitAt),
    saleCompleted: true,
    purchase: createPurchase(amount, loyaltyDiscount),
    alreadyEarnedStampForDay,
    usedLoyaltyReward: loyaltyDiscount > 0,
  });
}

// Simulate persistence without connecting to Neon.
function createStamp(
  id: number,
  visitAt: Date,
  amount = 60000,
  loyaltyDiscount = 0,
): LoyaltyStampRecord {
  const award = unwrap(
    evaluateStamp(100 + id, amount, visitAt, loyaltyDiscount),
  );

  return {
    id,
    memberId: award.memberId,
    saleId: award.saleId,
    rewardId: null,
    status: "AVAILABLE",
    source: award.source,
    visitDate: award.visitDate,
    qualifyingAmount: award.qualifyingAmount,
    minimumQualifyingPurchase: award.minimumQualifyingPurchase,
    programVersion: award.programVersion,
    earnedAt: visitAt,
    issuedAt: visitAt,
    consumedAt: null,
    expiredAt: null,
    reversedAt: null,
    reason: null,
    idempotencyKey: award.idempotencyKey,
    createdAt: visitAt,
    updatedAt: visitAt,
  };
}

function createReward(
  issue: LoyaltyRewardIssue,
  id = 200,
): LoyaltyRewardRecord {
  const { stampIds, ...rewardData } = issue;

  assert.equal(stampIds.length, issue.requiredStamps);

  return {
    ...rewardData,
    id,
    redeemedAt: null,
    expiredAt: null,
    revokedAt: null,
    reason: null,
    createdAt: issue.issuedAt,
    updatedAt: issue.issuedAt,
  };
}

function earnMilestoneReward() {
  const stamps = Array.from({ length: 5 }, (_, index) =>
    createStamp(index + 1, new Date(Date.UTC(2026, 10, index + 10, 15))),
  );

  const latestVisit = stamps[4].earnedAt;

  const activeMember: LoyaltyMemberRecord = {
    ...member,
    lastQualifyingVisitAt: latestVisit,
  };

  const issue = unwrap(
    prepareLoyaltyMilestoneReward({
      program,
      member: activeMember,
      stamps,
      now: latestVisit,
    }),
  );

  const reward = createReward(issue);

  const consumedStamps: LoyaltyStampRecord[] = stamps.map((stamp) => ({
    ...stamp,
    status: "CONSUMED",
    rewardId: reward.id,
    consumedAt: latestVisit,
    updatedAt: latestVisit,
  }));

  return {
    reward,
    stamps,
    consumedStamps,
    member: activeMember,
  };
}

function redeemReward(
  reward: LoyaltyRewardRecord,
  amount: number,
  config = program,
  hasPreviousCompletedPurchase = true,
) {
  return unwrap(
    evaluateLoyaltyRedemption({
      program: config,
      member,
      reward,
      customerId: member.customerId,
      eligibleSubtotal: amount,
      regularDiscountTotal: 0,
      alreadyRedeemedRewardForDay: false,
      hasPreviousCompletedPurchase,
      now,
    }),
  );
}

function createWelcomeReward() {
  const issue = unwrap(
    prepareLoyaltyWelcomeReward({
      program,
      member,
      isNewCustomer: true,
      alreadyIssuedWelcomeReward: false,
      now: enrolledAt,
    }),
  );

  return createReward(issue, 201);
}

test("five qualifying visits unlock a milestone reward", () => {
  const lifecycle = earnMilestoneReward();

  assert.equal(lifecycle.stamps.length, 5);
  assert.equal(lifecycle.reward.type, "VISIT_MILESTONE");
  assert.equal(lifecycle.reward.discountPercent, 20);
  assert.equal(lifecycle.reward.maximumDiscount, 40000);

  assert.ok(
    lifecycle.consumedStamps.every(
      (stamp) =>
        stamp.status === "CONSUMED" && stamp.rewardId === lifecycle.reward.id,
    ),
  );
});

test("consumed stamps cannot generate another reward", () => {
  const lifecycle = earnMilestoneReward();

  const result = prepareLoyaltyMilestoneReward({
    program,
    member: lifecycle.member,
    stamps: lifecycle.consumedStamps,
    now,
  });

  if (result.success) {
    throw new Error("Consumed stamps were reused.");
  }

  assert.equal(result.reason, "INSUFFICIENT_STAMPS");
});

test("reward redemption preserves technician production and earns a new stamp", () => {
  const { reward } = earnMilestoneReward();

  const redemption = redeemReward(reward, 100000);

  const checkout = unwrap(
    calculateLoyaltyCheckoutFinancials({
      subtotal: 100000,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: redemption.discountAmount,
      protectedCommissionBaseAmount: redemption.protectedCommissionBaseAmount,
    }),
  );

  assert.equal(reward.protectTechnicianCommissions, true);
  assert.equal(checkout.finalTotal, 80000);
  assert.equal(checkout.commissionBaseTotal, 100000);
  assert.equal(checkout.protectedCommissionBaseAmount, 20000);

  const technicianCommission = Math.round(checkout.commissionBaseTotal * 0.5);

  const salonRevenue = checkout.finalTotal - technicianCommission;

  assert.equal(technicianCommission, 50000);
  assert.equal(salonRevenue, 30000);

  const stamp = unwrap(
    evaluateStamp(500, 100000, now, redemption.discountAmount),
  );

  assert.equal(stamp.qualifyingAmount, 80000);
});

test("welcome discount at the minimum does not earn a stamp", () => {
  const reward = createWelcomeReward();

  const redemption = redeemReward(reward, 60000, program, false);

  assert.equal(redemption.discountAmount, 6000);
  assert.equal(redemption.finalEligibleAmount, 54000);

  const stamp = evaluateStamp(501, 60000, now, redemption.discountAmount);

  if (stamp.success) {
    throw new Error("Invalid stamp awarded.");
  }

  assert.equal(stamp.reason, "MINIMUM_PURCHASE_NOT_MET");
});

test("qualifying welcome redemption shares the discount and earns a stamp", () => {
  const reward = createWelcomeReward();

  const redemption = redeemReward(reward, 100000, program, false);

  assert.equal(reward.protectTechnicianCommissions, false);
  assert.equal(redemption.discountAmount, 10000);
  assert.equal(redemption.finalEligibleAmount, 90000);
  assert.equal(redemption.protectedCommissionBaseAmount, 0);

  const checkout = unwrap(
    calculateLoyaltyCheckoutFinancials({
      subtotal: 100000,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: redemption.discountAmount,
      protectedCommissionBaseAmount: redemption.protectedCommissionBaseAmount,
    }),
  );

  assert.equal(checkout.finalTotal, 90000);
  assert.equal(checkout.commissionBaseTotal, 90000);
  assert.equal(checkout.protectedCommissionBaseAmount, 0);

  const technicianCommission = Math.round(checkout.commissionBaseTotal * 0.5);

  const salonRevenue = checkout.finalTotal - technicianCommission;

  assert.equal(technicianCommission, 45000);
  assert.equal(salonRevenue, 45000);

  const stamp = unwrap(
    evaluateStamp(502, 100000, now, redemption.discountAmount),
  );

  assert.equal(stamp.qualifyingAmount, 90000);
});

test("daily stamp limit still applies after reward redemption", () => {
  const { reward } = earnMilestoneReward();

  const redemption = redeemReward(reward, 100000);

  const stamp = evaluateStamp(
    503,
    100000,
    now,
    redemption.discountAmount,
    program,
    true,
  );

  if (stamp.success) {
    throw new Error("Duplicate daily stamp awarded.");
  }

  assert.equal(stamp.reason, "DAILY_STAMP_LIMIT_REACHED");
});

test("paused program honors rewards without issuing new stamps", () => {
  const { reward } = earnMilestoneReward();

  const pausedProgram: LoyaltyProgramConfig = {
    ...program,
    status: "PAUSED",
    pausedAt: now,
  };

  const redemption = redeemReward(reward, 100000, pausedProgram);

  assert.equal(redemption.discountAmount, 20000);

  const stamp = evaluateStamp(
    504,
    100000,
    now,
    redemption.discountAmount,
    pausedProgram,
  );

  if (stamp.success) {
    throw new Error("Paused program awarded a stamp.");
  }

  assert.equal(stamp.reason, "PROGRAM_PAUSED");
});

test("previously issued rewards retain their original financial terms", () => {
  const { reward } = earnMilestoneReward();

  const updatedProgram: LoyaltyProgramConfig = {
    ...program,
    version: 2,
    rewardDiscountPercent: 15,
    rewardMaximumDiscount: 30000,
  };

  const redemption = redeemReward(reward, 300000, updatedProgram);

  assert.equal(redemption.discountPercent, 20);
  assert.equal(redemption.discountAmount, 40000);
  assert.equal(redemption.rewardProgramVersion, 1);
  assert.equal(redemption.programVersion, 2);
});

test("refund invalidates a stamp and its unused milestone reward", () => {
  const lifecycle = earnMilestoneReward();

  const stamp = lifecycle.consumedStamps[0];

  const correction = unwrap(
    planLoyaltySaleCorrection({
      saleId: stamp.saleId!,
      memberId: member.id,
      correctedEligibleAmount: 50000,
      fullyRefunded: false,
      stamp,
      stampReward: lifecycle.reward,
      redemption: null,
      redeemedReward: null,
      now,
    }),
  );

  assert.equal(correction.stampAction, "REVERSE");

  assert.equal(correction.earnedRewardAction, "REVOKE_AND_RECOVER_STAMPS");

  assert.equal(correction.modifyClosedPayroll, false);
});

test("full refund reverses the new stamp and restores the redeemed reward", () => {
  const { reward } = earnMilestoneReward();

  const preview = redeemReward(reward, 100000);

  const stamp = createStamp(10, now, 100000, preview.discountAmount);

  const redeemedReward: LoyaltyRewardRecord = {
    ...reward,
    status: "REDEEMED",
    redeemedAt: now,
    updatedAt: now,
  };

  const redemption: LoyaltyRedemptionRecord = {
    id: 300,
    memberId: member.id,
    rewardId: reward.id,
    saleId: stamp.saleId!,
    status: "COMPLETED",
    redemptionDate: preview.redemptionDate,
    eligibleSubtotal: preview.eligibleSubtotal,
    discountPercent: preview.discountPercent,
    maximumDiscount: preview.maximumDiscount,
    minimumPurchase: preview.minimumPurchase,
    discountAmount: preview.discountAmount,
    finalEligibleAmount: preview.finalEligibleAmount,
    protectedCommissionBaseAmount: preview.protectedCommissionBaseAmount,
    programVersion: preview.programVersion,
    rewardExpiresAt: preview.rewardExpiresAt,
    recordedByUserId: 1,
    redeemedAt: now,
    reversedAt: null,
    reversalReason: null,
    reviewReason: null,
    idempotencyKey: "lifecycle-redemption:300",
    createdAt: now,
    updatedAt: now,
  };

  const correction = unwrap(
    planLoyaltySaleCorrection({
      saleId: stamp.saleId!,
      memberId: member.id,
      correctedEligibleAmount: 0,
      fullyRefunded: true,
      stamp,
      stampReward: null,
      redemption,
      redeemedReward,
      now,
    }),
  );

  assert.equal(correction.stampAction, "REVERSE");
  assert.equal(correction.redemptionAction, "REVERSE");
  assert.equal(correction.redeemedRewardAction, "RESTORE");
  assert.equal(correction.requiresOwnerReview, false);
  assert.equal(correction.modifyTechnicianCommissions, false);
  assert.equal(correction.modifyClosedPayroll, false);
});
