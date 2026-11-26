import assert from "node:assert/strict";
import { test } from "node:test";

import { calculateCheckoutCommissionDiscount } from "../src/lib/checkout/commission-discount";

test("ordinary checkout without a discount preserves revenue", () => {
  assert.equal(calculateCheckoutCommissionDiscount(100000, 0), 0);
});

test("ordinary discounts reduce commissionable revenue", () => {
  assert.equal(calculateCheckoutCommissionDiscount(100000, 15000), 15000);
});

test("welcome discounts reduce commissionable revenue", () => {
  assert.equal(calculateCheckoutCommissionDiscount(100000, 10000, 0), 10000);
});

test("milestone rewards preserve full commissionable revenue", () => {
  assert.equal(calculateCheckoutCommissionDiscount(100000, 20000, 20000), 0);
});

test("capped milestone discounts preserve commissionable revenue", () => {
  assert.equal(calculateCheckoutCommissionDiscount(300000, 40000, 40000), 0);
});

test("rejects partial commission protection", () => {
  assert.throws(
    () => calculateCheckoutCommissionDiscount(100000, 20000, 10000),
    /INVALID_CHECKOUT_COMMISSION_PROTECTION/,
  );
});

test("rejects protection exceeding the actual discount", () => {
  assert.throws(
    () => calculateCheckoutCommissionDiscount(100000, 20000, 30000),
    /INVALID_CHECKOUT_COMMISSION_PROTECTION/,
  );
});

test("rejects discounts exceeding the subtotal", () => {
  assert.throws(
    () => calculateCheckoutCommissionDiscount(100000, 120000),
    /INVALID_CHECKOUT_DISCOUNT/,
  );
});

test("rejects invalid financial amounts", () => {
  for (const amount of [-1, NaN, Infinity, 1.5, 2_147_483_648]) {
    assert.throws(
      () => calculateCheckoutCommissionDiscount(100000, amount),
      /INVALID_CHECKOUT_DISCOUNT/,
    );
  }
});
