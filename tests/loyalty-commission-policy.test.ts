import assert from "node:assert/strict";
import { test } from "node:test";

import type { LoyaltyRewardType } from "../src/generated/prisma/client";

import { isValidLoyaltyCommissionPolicy } from "../src/lib/loyalty/commission-policy";

test("accepts shared welcome discounts", () => {
  assert.equal(isValidLoyaltyCommissionPolicy("WELCOME", false), true);
});

test("rejects fully protected welcome discounts", () => {
  assert.equal(isValidLoyaltyCommissionPolicy("WELCOME", true), false);
});

test("accepts fully protected milestone discounts", () => {
  assert.equal(isValidLoyaltyCommissionPolicy("VISIT_MILESTONE", true), true);
});

test("rejects unprotected milestone discounts", () => {
  assert.equal(isValidLoyaltyCommissionPolicy("VISIT_MILESTONE", false), false);
});

test("restricts manual rewards until their policy is implemented", () => {
  assert.equal(isValidLoyaltyCommissionPolicy("MANUAL", true), false);

  assert.equal(isValidLoyaltyCommissionPolicy("MANUAL", false), false);
});

test("rejects unsupported reward types", () => {
  assert.equal(
    isValidLoyaltyCommissionPolicy("INVALID" as LoyaltyRewardType, true),
    false,
  );
});

test("rejects nonboolean commission protection values", () => {
  assert.equal(
    isValidLoyaltyCommissionPolicy("WELCOME", "false" as unknown as boolean),
    false,
  );

  assert.equal(
    isValidLoyaltyCommissionPolicy("VISIT_MILESTONE", 1 as unknown as boolean),
    false,
  );
});
