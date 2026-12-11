import assert from "node:assert/strict";
import { test } from "node:test";

import type { LoyaltyReviewCaseType } from "../src/generated/prisma/client";

import {
  getLoyaltyReviewClosurePolicy,
  assertLoyaltyReviewClosureVerified,
  type LoyaltyReviewClosureRequirement,
} from "../src/lib/loyalty/review-closure-verification";

const expectedRequirements = {
  REDEEMED_REWARD_INVALIDATED: "INVALIDATED_REWARD_RECONCILIATION",

  REDEEMED_REFERRAL_INVALIDATED: "INVALIDATED_REWARD_RECONCILIATION",
  PARTIAL_REFUND: "PARTIAL_REFUND_RECONCILIATION",

  WELCOME_REFUND_VERIFICATION: "FINANCIAL_REFUND_VERIFICATION",

  REWARD_RESTORATION_BLOCKED: "REWARD_LIFECYCLE_RECONCILIATION",

  INCONSISTENT_ACTIVITY: "MEMBERSHIP_ACTIVITY_RECONCILIATION",

  AMBIGUOUS_CUSTOMER_ATTRIBUTION: "CUSTOMER_ATTRIBUTION_VERIFICATION",

  MANUAL_STAMP_REVIEW: "MANUAL_STAMP_VERIFICATION",
} as const satisfies Record<
  LoyaltyReviewCaseType,
  LoyaltyReviewClosureRequirement
>;

const reviewTypes = Object.keys(
  expectedRequirements,
) as LoyaltyReviewCaseType[];

// Verify the evidence requirements for every
// supported administrative review category.

for (const type of reviewTypes) {
  test(`${type} requires the correct verification workflow`, () => {
    const policy = getLoyaltyReviewClosurePolicy(type);

    assert.equal(policy.requirement, expectedRequirements[type]);

    assert.equal(policy.automaticClosureAllowed, false);

    assert.ok(policy.message.trim().length > 0);
  });

  test(`${type} cannot close without verified reconciliation`, () => {
    assert.throws(
      () => assertLoyaltyReviewClosureVerified(type),

      new RegExp(
        `LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED:${expectedRequirements[type]}`,
      ),
    );
  });
}

test("defines verification requirements for all eight review categories", () => {
  assert.equal(reviewTypes.length, 8);
});

test("rejects unsupported administrative review categories", () => {
  assert.throws(
    () => getLoyaltyReviewClosurePolicy("UNKNOWN" as LoyaltyReviewCaseType),
    /LOYALTY_UNKNOWN_REVIEW_CLOSURE_TYPE/,
  );
});

test("rejects inherited object property names as review categories", () => {
  for (const type of ["constructor", "toString", "__proto__"]) {
    assert.throws(
      () => getLoyaltyReviewClosurePolicy(type as LoyaltyReviewCaseType),
      /LOYALTY_UNKNOWN_REVIEW_CLOSURE_TYPE/,
    );
  }
});

test("returns independent closure policy objects", () => {
  const first = getLoyaltyReviewClosurePolicy("WELCOME_REFUND_VERIFICATION");

  first.message = "Modified test message";

  const second = getLoyaltyReviewClosurePolicy("WELCOME_REFUND_VERIFICATION");

  assert.notEqual(first.message, second.message);

  assert.equal(second.requirement, "FINANCIAL_REFUND_VERIFICATION");
});

test("repeated closure attempts remain restricted", () => {
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.throws(
      () => assertLoyaltyReviewClosureVerified("WELCOME_REFUND_VERIFICATION"),
      /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED:FINANCIAL_REFUND_VERIFICATION/,
    );
  }
});
