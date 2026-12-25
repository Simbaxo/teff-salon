import { test } from "node:test";
import assert from "node:assert/strict";
import { isLegacyGelComboDate, calculateGelComboPrices } from "../src/lib/promotions/gel-mani-pedi.ts";
test("old promotion remains available for dates before January 2 only", () => {
  assert.equal(isLegacyGelComboDate("2026-12-31"), true);
  assert.equal(isLegacyGelComboDate("2027-01-01"), true);
  assert.equal(isLegacyGelComboDate("2027-01-02"), false);
  assert.equal(isLegacyGelComboDate("2027-02-01"), false);
  assert.equal(isLegacyGelComboDate(""), false);
  assert.equal(isLegacyGelComboDate("2027-1-2"), false);
});
test("historical combo calculation still preserves the original 100000 price", () => {
  const result = calculateGelComboPrices([{serviceId:1,price:60000},{serviceId:2,price:60000}]);
  assert.deepEqual(result.map((item) => item.price), [50000,50000]);
});
