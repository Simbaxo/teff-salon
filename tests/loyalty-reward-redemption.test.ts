import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  evaluateLoyaltyRedemption,
  selectOldestEligibleReward,
  type LoyaltyRedemptionInput,
} from "../src/lib/loyalty/reward-redemption";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyRewardRecord,
  LoyaltyFailureReason,
} from "../src/lib/loyalty/types";

const now = new Date("2026-11-25T15:00:00.000Z");
const enrolledAt = new Date("2026-11-01T15:00:00.000Z");
const earnedAt = new Date("2026-11-20T15:00:00.000Z");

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
  lastQualifyingVisitAt: earnedAt,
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

const reward: LoyaltyRewardRecord = {
  id: 100,
  memberId: 1,
  type: "VISIT_MILESTONE",
  status: "AVAILABLE",
  discountPercent: 20,
  maximumDiscount: 40000,
  minimumPurchase: 60000,
  protectTechnicianCommissions: true,
  programVersion: 1,
  requiredStamps: 5,
  earnedAt,
  issuedAt: earnedAt,
  expiresAt: new Date("2027-01-19T15:00:00.000Z"),
  validityDays: 60,
  redeemedAt: null,
  expiredAt: null,
  revokedAt: null,
  reason: null,
  idempotencyKey: "test-reward:100",
  createdAt: earnedAt,
  updatedAt: earnedAt,
};

const welcomeReward: LoyaltyRewardRecord = {
  ...reward,
  id: 101,
  type: "WELCOME",
  discountPercent: 10,
  maximumDiscount: 20000,
  protectTechnicianCommissions: false,
  requiredStamps: 0,
  earnedAt: enrolledAt,
  issuedAt: enrolledAt,
  expiresAt: new Date("2026-12-01T15:00:00.000Z"),
  validityDays: 30,
  idempotencyKey: "test-welcome:101",
};

const validInput: LoyaltyRedemptionInput = {
  program,
  member,
  reward,
  customerId: 10,
  eligibleSubtotal: 100000,
  regularDiscountTotal: 0,
  alreadyRedeemedRewardForDay: false,
  hasPreviousCompletedPurchase: true,
  now,
};

function evaluate(changes: Partial<LoyaltyRedemptionInput> = {}) {
  return evaluateLoyaltyRedemption({
    ...validInput,
    ...changes,
  });
}

function preview(changes: Partial<LoyaltyRedemptionInput> = {}) {
  const result = evaluate(changes);

  if (!result.success) {
    throw new Error(result.reason);
  }

  return result.data;
}

function expectRejected(
  changes: Partial<LoyaltyRedemptionInput>,
  reason: LoyaltyFailureReason,
) {
  const result = evaluate(changes);

  if (result.success) {
    throw new Error("Expected redemption rejection.");
  }

  assert.equal(result.reason, reason);
}

test("accepts a valid loyalty reward", () => {
  const result = preview();

  assert.equal(result.rewardId, 100);
  assert.equal(result.memberId, 1);
  assert.equal(result.customerId, 10);
  assert.equal(result.discountAmount, 20000);
  assert.equal(result.finalEligibleAmount, 80000);
});

test("protects technician commissionable revenue", () => {
  assert.equal(preview().protectedCommissionBaseAmount, 20000);
});

test("enforces the maximum reward discount", () => {
  assert.equal(preview({ eligibleSubtotal: 300000 }).discountAmount, 40000);
});

test("accepts the exact redemption minimum", () => {
  assert.equal(preview({ eligibleSubtotal: 60000 }).finalEligibleAmount, 48000);
});

test("rejects purchases below the minimum", () => {
  expectRejected({ eligibleSubtotal: 59999 }, "MINIMUM_PURCHASE_NOT_MET");
});

test("rejects redemption in DRAFT mode", () => {
  expectRejected(
    { program: { ...program, status: "DRAFT" } },
    "PROGRAM_INACTIVE",
  );
});

test("honors existing rewards in PAUSED mode", () => {
  assert.equal(
    evaluate({
      program: { ...program, status: "PAUSED" },
    }).success,
    true,
  );
});

test("rejects invalid program configuration", () => {
  expectRejected(
    {
      program: {
        ...program,
        maximumRedemptionsPerDay: 2,
      },
    },
    "PROGRAM_NOT_CONFIGURED",
  );
});

test("rejects suspended memberships", () => {
  expectRejected(
    { member: { ...member, status: "SUSPENDED" } },
    "MEMBER_SUSPENDED",
  );
});

test("rejects mismatched customer identities", () => {
  expectRejected({ customerId: 20 }, "CUSTOMER_NOT_ELIGIBLE");
});

test("requires verified phone ownership", () => {
  expectRejected(
    { member: { ...member, verifiedPhone: null } },
    "PHONE_NOT_VERIFIED",
  );
});

test("rejects future phone verification timestamps", () => {
  expectRejected(
    {
      member: {
        ...member,
        phoneVerifiedAt: new Date("2027-01-01"),
      },
    },
    "PHONE_NOT_VERIFIED",
  );
});

test("requires accepted program terms", () => {
  expectRejected(
    { member: { ...member, termsAcceptedAt: null } },
    "CONSENT_REQUIRED",
  );
});

test("requires accepted privacy policy", () => {
  expectRejected(
    {
      member: {
        ...member,
        privacyPolicyAcceptedAt: null,
      },
    },
    "CONSENT_REQUIRED",
  );
});

test("does not require optional WhatsApp consent", () => {
  assert.equal(evaluate().success, true);
});

test("rejects another member's reward", () => {
  expectRejected(
    { reward: { ...reward, memberId: 2 } },
    "REWARD_OWNERSHIP_MISMATCH",
  );
});

test("rejects rewards already redeemed", () => {
  expectRejected(
    { reward: { ...reward, status: "REDEEMED" } },
    "REWARD_NOT_AVAILABLE",
  );
});

test("rejects revoked rewards", () => {
  expectRejected(
    { reward: { ...reward, status: "REVOKED" } },
    "REWARD_NOT_AVAILABLE",
  );
});

test("rejects expired reward statuses", () => {
  expectRejected(
    { reward: { ...reward, status: "EXPIRED" } },
    "REWARD_EXPIRED",
  );
});

test("rejects rewards expired by timestamp", () => {
  expectRejected(
    { now: new Date("2027-01-20T15:00:00.000Z") },
    "REWARD_EXPIRED",
  );
});

test("rejects redemption at the exact expiration time", () => {
  expectRejected({ now: reward.expiresAt }, "REWARD_EXPIRED");
});

test("accepts redemption immediately before expiration", () => {
  assert.equal(
    evaluate({
      now: new Date(reward.expiresAt.getTime() - 1),
    }).success,
    true,
  );
});

test("rejects inconsistent reward lifecycle data", () => {
  expectRejected(
    { reward: { ...reward, redeemedAt: now } },
    "INVALID_REWARD_TERMS",
  );
});

test("rejects future reward issuance", () => {
  expectRejected(
    {
      reward: {
        ...reward,
        issuedAt: new Date("2026-11-26"),
      },
    },
    "INVALID_REWARD_TERMS",
  );
});

test("rejects discount stacking", () => {
  expectRejected(
    { regularDiscountTotal: 10000 },
    "DISCOUNT_STACKING_NOT_ALLOWED",
  );
});

test("rejects multiple daily redemptions", () => {
  expectRejected(
    { alreadyRedeemedRewardForDay: true },
    "DAILY_REDEMPTION_LIMIT_REACHED",
  );
});

test("rejects invalid financial amounts", () => {
  for (const eligibleSubtotal of [-1, 60000.5, NaN, Infinity]) {
    expectRejected({ eligibleSubtotal }, "INVALID_FINANCIAL_AMOUNT");
  }
});

test("rejects invalid reward terms", () => {
  expectRejected(
    { reward: { ...reward, discountPercent: 101 } },
    "INVALID_REWARD_TERMS",
  );
});

test("rejects milestone rewards without commission protection", () => {
  expectRejected(
    {
      reward: {
        ...reward,
        protectTechnicianCommissions: false,
      },
    },
    "INVALID_REWARD_TERMS",
  );
});

test("preserves original reward terms after configuration changes", () => {
  const result = preview({
    eligibleSubtotal: 300000,
    program: {
      ...program,
      version: 2,
      rewardMaximumDiscount: 30000,
    },
  });

  assert.equal(result.discountAmount, 40000);
  assert.equal(result.programVersion, 2);
  assert.equal(result.rewardProgramVersion, 1);
});

test("uses Colombia-local redemption dates", () => {
  const result = preview({
    now: new Date("2026-11-26T04:59:59.999Z"),
  });

  assert.equal(result.redemptionDate, "2026-11-25");
});

test("accepts a welcome reward on the first purchase", () => {
  const result = preview({
    reward: welcomeReward,
    hasPreviousCompletedPurchase: false,
  });

  assert.equal(result.discountAmount, 10000);
  assert.equal(result.finalEligibleAmount, 90000);
});

test("rejects welcome rewards after a previous purchase", () => {
  expectRejected(
    {
      reward: welcomeReward,
      hasPreviousCompletedPurchase: true,
    },
    "WELCOME_REWARD_NOT_ELIGIBLE",
  );
});

test("honors an issued welcome reward when new issuance is disabled", () => {
  assert.equal(
    evaluate({
      reward: welcomeReward,
      hasPreviousCompletedPurchase: false,
      program: {
        ...program,
        welcomeDiscountEnabled: false,
      },
    }).success,
    true,
  );
});

test("selects the oldest eligible reward", () => {
  const newerReward = {
    ...reward,
    id: 200,
    earnedAt: new Date("2026-11-21T15:00:00.000Z"),
    issuedAt: new Date("2026-11-21T15:00:00.000Z"),
  };

  const result = selectOldestEligibleReward({
    ...validInput,
    rewards: [newerReward, reward],
  });

  assert.equal(result?.rewardId, 100);
});

test("skips rewards that are no longer available", () => {
  const result = selectOldestEligibleReward({
    ...validInput,
    rewards: [
      {
        ...reward,
        id: 99,
        status: "REVOKED",
      },
      reward,
    ],
  });

  assert.equal(result?.rewardId, 100);
});

test("skips rewards with unmet purchase minimums", () => {
  const result = selectOldestEligibleReward({
    ...validInput,
    rewards: [
      {
        ...reward,
        id: 99,
        minimumPurchase: 150000,
      },
      reward,
    ],
  });

  assert.equal(result?.rewardId, 100);
});

test("returns null when no reward is eligible", () => {
  const result = selectOldestEligibleReward({
    ...validInput,
    rewards: [{ ...reward, status: "REDEEMED" }],
  });

  assert.equal(result, null);
});

test("returns null for an empty reward collection", () => {
  const result = selectOldestEligibleReward({
    ...validInput,
    rewards: [],
  });

  assert.equal(result, null);
});

test("does not mutate the reward collection", () => {
  const rewards = [{ ...reward, id: 200 }, reward];

  selectOldestEligibleReward({
    ...validInput,
    rewards,
  });

  assert.deepEqual(
    rewards.map((item) => item.id),
    [200, 100],
  );
});

test("welcome redemption does not protect technician commission revenue", () => {
  const result = preview({
    reward: welcomeReward,
    hasPreviousCompletedPurchase: false,
    eligibleSubtotal: 100000,
  });

  assert.equal(result.discountAmount, 10000);
  assert.equal(result.finalEligibleAmount, 90000);
  assert.equal(result.protectedCommissionBaseAmount, 0);
});

test("rejects welcome rewards with full commission protection", () => {
  expectRejected(
    {
      reward: {
        ...welcomeReward,
        protectTechnicianCommissions: true,
      },
      hasPreviousCompletedPurchase: false,
    },
    "INVALID_REWARD_TERMS",
  );
});

test("preserves full commission protection for milestone redemption", () => {
  const result = preview({
    reward,
    eligibleSubtotal: 100000,
  });

  assert.equal(result.discountAmount, 20000);
  assert.equal(result.finalEligibleAmount, 80000);
  assert.equal(result.protectedCommissionBaseAmount, 20000);
});
