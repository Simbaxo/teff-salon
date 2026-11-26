import assert from "node:assert/strict";
import { test } from "node:test";

import {
  resolveLoyaltyCheckoutCustomer,
  parseCheckoutLoyaltyRewardId,
  LoyaltyCheckoutRejected,
} from "../src/lib/checkout/prepare-loyalty-checkout";

test("resolves a single checkout customer", () => {
  assert.equal(resolveLoyaltyCheckoutCustomer([{ customerId: 15 }]), 15);
});

test("supports one customer receiving multiple services", () => {
  assert.equal(
    resolveLoyaltyCheckoutCustomer([
      { customerId: 15 },
      { customerId: 15 },
      { customerId: 15 },
    ]),
    15,
  );
});

test("rejects ambiguous multiple-customer attribution", () => {
  assert.equal(
    resolveLoyaltyCheckoutCustomer([{ customerId: 15 }, { customerId: 20 }]),
    null,
  );
});

test("rejects checkout without customer records", () => {
  assert.equal(resolveLoyaltyCheckoutCustomer([]), null);
});

test("rejects invalid customer identifiers", () => {
  for (const customerId of [0, -1, NaN, Infinity, 1.5, 2_147_483_648]) {
    assert.equal(resolveLoyaltyCheckoutCustomer([{ customerId }]), null);
  }
});

test("ordinary checkout does not require a reward", () => {
  assert.equal(parseCheckoutLoyaltyRewardId(undefined), null);

  assert.equal(parseCheckoutLoyaltyRewardId(null), null);
});

test("accepts a valid selected reward identifier", () => {
  assert.equal(parseCheckoutLoyaltyRewardId(123), 123);
});

test("rejects invalid reward identifiers", () => {
  for (const value of [
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    2_147_483_648,
    "123",
    true,
    {},
    [],
  ]) {
    assert.throws(
      () => parseCheckoutLoyaltyRewardId(value),
      (error: unknown) =>
        error instanceof LoyaltyCheckoutRejected &&
        error.reason === "INVALID_REWARD_ID",
    );
  }
});
