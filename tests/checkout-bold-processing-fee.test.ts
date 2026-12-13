import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allocateBoldProcessingFee,
  calculateBoldProcessingFee,
} from "../src/lib/checkout/bold-processing-fee";

test("preserves the existing Bold fee at the checkout threshold", () => {
  assert.equal(calculateBoldProcessingFee(0), 0);
  assert.equal(calculateBoldProcessingFee(100_000), 5_000);
  assert.equal(calculateBoldProcessingFee(100_010), 5_001);
});

test("allocates one fee across the Bold portions of the customer sales", () => {
  assert.deepEqual(
    allocateBoldProcessingFee([60_000, 0, 60_000]),
    [3_000, 0, 3_000],
  );
  assert.deepEqual(allocateBoldProcessingFee([0, 0]), [0, 0]);
});

test("allocates every peso of a fee that does not divide evenly", () => {
  assert.deepEqual(
    allocateBoldProcessingFee([20_000, 20_000, 20_000]),
    [1_666, 1_667, 1_667],
  );
});
