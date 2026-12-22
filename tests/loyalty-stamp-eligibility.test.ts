import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import { evaluateLoyaltyStampEligibility } from "../src/lib/loyalty/stamp-eligibility";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyStampEligibilityInput,
  LoyaltyFailureReason,
} from "../src/lib/loyalty/types";

const now = new Date("2026-11-25T15:00:00.000Z");

const program: LoyaltyProgramConfig = {
  id: LOYALTY_PROGRAM_ID,
  ...LOYALTY_DEFAULTS,
  status: "ACTIVE",
  launchedAt: now,
  pausedAt: null,
  createdAt: now,
  updatedAt: now,
};

const member: LoyaltyMemberRecord = {
  id: 1,
  customerId: 10,
  status: "ACTIVE",
  verifiedPhone: "+573001234567",
  phoneVerifiedAt: now,
  enrolledAt: now,
  enrollmentSource: null,
  enrollmentSourceConsentVersion: null,
  enrollmentSourceConsentAt: null,
  lastQualifyingVisitAt: null,
  termsAcceptedAt: now,
  termsVersion: "1.0",
  privacyPolicyAcceptedAt: now,
  privacyPolicyVersion: "1.0",
  whatsappConsent: false,
  whatsappConsentUpdatedAt: null,
  appointmentWhatsappPreferencePhone: null,
  appointmentWhatsappConsentAt: null,
  suspendedAt: null,
  suspensionReason: null,
  createdAt: now,
  updatedAt: now,
};

const validInput: LoyaltyStampEligibilityInput = {
  program,
  member,
  customerId: 10,
  saleId: 100,
  visitDate: "2026-11-25",
  saleCompleted: true,
  purchase: {
    customerId: 10,
    eligibleSubtotal: 60000,
    excludedSubtotal: 0,
    allocatedRegularDiscount: 0,
    allocatedLoyaltyDiscount: 0,
    finalEligibleAmount: 60000,
  },
  alreadyEarnedStampForDay: false,
  usedLoyaltyReward: false,
};

function evaluate(changes: Partial<LoyaltyStampEligibilityInput> = {}) {
  return evaluateLoyaltyStampEligibility({
    ...validInput,
    ...changes,
  });
}

function expectRejected(
  changes: Partial<LoyaltyStampEligibilityInput>,
  reason: LoyaltyFailureReason,
) {
  const result = evaluate(changes);

  if (result.success) {
    throw new Error("Expected stamp rejection.");
  }

  assert.equal(result.reason, reason);
}

test("awards a stamp for a qualifying completed sale", () => {
  const result = evaluate();

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.qualifyingAmount, 60000);
  assert.equal(result.data.memberId, 1);
  assert.equal(result.data.customerId, 10);
  assert.equal(result.data.saleId, 100);
  assert.equal(result.data.source, "CHECKOUT");
});

test("generates a deterministic stamp idempotency key", () => {
  const result = evaluate();

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.idempotencyKey, "loyalty-stamp:checkout:1:100");
});

test("preserves the program version and purchase minimum", () => {
  const result = evaluate({
    program: {
      ...program,
      version: 2,
      minimumQualifyingPurchase: 50000,
    },
  });

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.programVersion, 2);
  assert.equal(result.data.minimumQualifyingPurchase, 50000);
});

test("rejects stamp accumulation in DRAFT mode", () => {
  expectRejected(
    {
      program: {
        ...program,
        status: "DRAFT",
      },
    },
    "PROGRAM_INACTIVE",
  );
});

test("rejects stamp accumulation in PAUSED mode", () => {
  expectRejected(
    {
      program: {
        ...program,
        status: "PAUSED",
      },
    },
    "PROGRAM_PAUSED",
  );
});

test("rejects invalid program configuration", () => {
  expectRejected(
    {
      program: {
        ...program,
        minimumQualifyingPurchase: -1,
      },
    },
    "PROGRAM_NOT_CONFIGURED",
  );
});

test("rejects suspended memberships", () => {
  expectRejected(
    {
      member: {
        ...member,
        status: "SUSPENDED",
      },
    },
    "MEMBER_SUSPENDED",
  );
});

test("rejects a mismatched customer identity", () => {
  expectRejected({ customerId: 20 }, "CUSTOMER_NOT_ELIGIBLE");
});

test("rejects another customer's purchase", () => {
  expectRejected(
    {
      purchase: {
        ...validInput.purchase,
        customerId: 20,
      },
    },
    "CUSTOMER_NOT_ELIGIBLE",
  );
});

test("rejects invalid membership identifiers", () => {
  expectRejected(
    {
      member: {
        ...member,
        id: 0,
      },
    },
    "CUSTOMER_NOT_ELIGIBLE",
  );
});

test("rejects customers without verified phones", () => {
  expectRejected(
    {
      member: {
        ...member,
        verifiedPhone: null,
      },
    },
    "PHONE_NOT_VERIFIED",
  );
});

test("rejects invalid verified phone formats", () => {
  expectRejected(
    {
      member: {
        ...member,
        verifiedPhone: "invalid",
      },
    },
    "PHONE_NOT_VERIFIED",
  );
});

test("requires a phone verification timestamp", () => {
  expectRejected(
    {
      member: {
        ...member,
        phoneVerifiedAt: null,
      },
    },
    "PHONE_NOT_VERIFIED",
  );
});

test("requires acceptance of program terms", () => {
  expectRejected(
    {
      member: {
        ...member,
        termsAcceptedAt: null,
      },
    },
    "CONSENT_REQUIRED",
  );
});

test("requires a valid terms version", () => {
  expectRejected(
    {
      member: {
        ...member,
        termsVersion: "",
      },
    },
    "CONSENT_REQUIRED",
  );
});

test("requires privacy policy acceptance", () => {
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

test("requires a privacy policy version", () => {
  expectRejected(
    {
      member: {
        ...member,
        privacyPolicyVersion: null,
      },
    },
    "CONSENT_REQUIRED",
  );
});

test("does not require optional WhatsApp consent", () => {
  assert.equal(
    evaluate({
      member: {
        ...member,
        whatsappConsent: false,
      },
    }).success,
    true,
  );
});

test("rejects incomplete sales", () => {
  expectRejected({ saleCompleted: false }, "SALE_NOT_COMPLETED");
});

test("rejects invalid sale identifiers", () => {
  expectRejected({ saleId: 0 }, "SALE_NOT_COMPLETED");
});

test("rejects invalid visit dates", () => {
  expectRejected({ visitDate: "2026-11-31" }, "CUSTOMER_NOT_ELIGIBLE");
});

test("rejects purchases below the qualifying minimum", () => {
  expectRejected(
    {
      purchase: {
        ...validInput.purchase,
        eligibleSubtotal: 59999,
        finalEligibleAmount: 59999,
      },
    },
    "MINIMUM_PURCHASE_NOT_MET",
  );
});

test("excluded items do not contribute to stamp eligibility", () => {
  expectRejected(
    {
      purchase: {
        ...validInput.purchase,
        eligibleSubtotal: 50000,
        excludedSubtotal: 20000,
        finalEligibleAmount: 50000,
      },
    },
    "MINIMUM_PURCHASE_NOT_MET",
  );
});

test("rejects a discounted purchase below the minimum", () => {
  expectRejected(
    {
      purchase: {
        ...validInput.purchase,
        allocatedRegularDiscount: 10000,
        finalEligibleAmount: 50000,
      },
    },
    "MINIMUM_PURCHASE_NOT_MET",
  );
});

test("accepts qualifying reward redemption purchases", () => {
  assert.equal(
    evaluate({
      usedLoyaltyReward: true,
      purchase: {
        ...validInput.purchase,
        eligibleSubtotal: 75000,
        allocatedLoyaltyDiscount: 15000,
        finalEligibleAmount: 60000,
      },
    }).success,
    true,
  );
});

test("rejects reward redemptions below the net minimum", () => {
  expectRejected(
    {
      usedLoyaltyReward: true,
      purchase: {
        ...validInput.purchase,
        allocatedLoyaltyDiscount: 12000,
        finalEligibleAmount: 48000,
      },
    },
    "MINIMUM_PURCHASE_NOT_MET",
  );
});

test("accepts qualifying welcome discount purchases", () => {
  assert.equal(
    evaluate({
      usedLoyaltyReward: true,
      purchase: {
        ...validInput.purchase,
        eligibleSubtotal: 100000,
        allocatedLoyaltyDiscount: 10000,
        finalEligibleAmount: 90000,
      },
    }).success,
    true,
  );
});

test("rejects duplicate daily stamps", () => {
  expectRejected(
    { alreadyEarnedStampForDay: true },
    "DAILY_STAMP_LIMIT_REACHED",
  );
});

test("rejects inconsistent financial snapshots", () => {
  expectRejected(
    {
      purchase: {
        ...validInput.purchase,
        finalEligibleAmount: 70000,
      },
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects negative financial amounts", () => {
  expectRejected(
    {
      purchase: {
        ...validInput.purchase,
        allocatedRegularDiscount: -10000,
        finalEligibleAmount: 70000,
      },
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects purchases without eligible services", () => {
  expectRejected(
    {
      purchase: {
        ...validInput.purchase,
        eligibleSubtotal: 0,
        finalEligibleAmount: 0,
      },
    },
    "NO_ELIGIBLE_ITEMS",
  );
});

test("rejects stacked discounts", () => {
  expectRejected(
    {
      usedLoyaltyReward: true,
      purchase: {
        ...validInput.purchase,
        eligibleSubtotal: 100000,
        allocatedRegularDiscount: 10000,
        allocatedLoyaltyDiscount: 20000,
        finalEligibleAmount: 70000,
      },
    },
    "DISCOUNT_STACKING_NOT_ALLOWED",
  );
});

test("rejects inconsistent reward redemption information", () => {
  expectRejected({ usedLoyaltyReward: true }, "INVALID_FINANCIAL_AMOUNT");
});

test("rejects an unreported loyalty discount", () => {
  expectRejected(
    {
      purchase: {
        ...validInput.purchase,
        eligibleSubtotal: 100000,
        allocatedLoyaltyDiscount: 20000,
        finalEligibleAmount: 80000,
      },
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});
