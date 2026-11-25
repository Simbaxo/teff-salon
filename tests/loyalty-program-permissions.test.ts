import assert from "node:assert/strict";
import { test } from "node:test";

import {
  evaluateLoyaltyOperation,
  canPerformLoyaltyOperation,
  type LoyaltyProgramStatus,
} from "../src/lib/loyalty/program-permissions";

import type { LoyaltyOperation } from "../src/lib/loyalty/types";

const operations: LoyaltyOperation[] = [
  "ENROLL",
  "EARN_STAMP",
  "ISSUE_REWARD",
  "REDEEM_REWARD",
  "ISSUE_WELCOME_REWARD",
  "VIEW_CARD",
  "SEND_NOTIFICATION",
  "MANUAL_ADJUSTMENT",
  "REVERSE_TRANSACTION",
];

const draftAllowed = new Set<LoyaltyOperation>([
  "MANUAL_ADJUSTMENT",
  "REVERSE_TRANSACTION",
]);

const pausedAllowed = new Set<LoyaltyOperation>([
  "REDEEM_REWARD",
  "VIEW_CARD",
  "MANUAL_ADJUSTMENT",
  "REVERSE_TRANSACTION",
]);

for (const operation of operations) {
  test(`ACTIVE permits ${operation}`, () => {
    const result = evaluateLoyaltyOperation("ACTIVE", operation);

    assert.deepEqual(result, {
      success: true,
      data: { operation },
    });
  });
}

for (const operation of operations) {
  test(`DRAFT correctly controls ${operation}`, () => {
    const result = evaluateLoyaltyOperation("DRAFT", operation);

    assert.equal(result.success, draftAllowed.has(operation));

    if (!result.success) {
      assert.equal(result.reason, "PROGRAM_INACTIVE");
    }
  });
}

for (const operation of operations) {
  test(`PAUSED correctly controls ${operation}`, () => {
    const result = evaluateLoyaltyOperation("PAUSED", operation);

    assert.equal(result.success, pausedAllowed.has(operation));

    if (!result.success) {
      assert.equal(result.reason, "PROGRAM_PAUSED");
    }
  });
}

test("rejects an unconfigured program", () => {
  for (const operation of operations) {
    const result = evaluateLoyaltyOperation(null, operation);

    assert.equal(result.success, false);

    if (!result.success) {
      assert.equal(result.reason, "PROGRAM_NOT_CONFIGURED");
    }
  }
});

test("rejects an undefined program configuration", () => {
  const result = evaluateLoyaltyOperation(undefined, "ENROLL");

  assert.equal(result.success, false);

  if (!result.success) {
    assert.equal(result.reason, "PROGRAM_NOT_CONFIGURED");
  }
});

test("rejects unsupported program statuses", () => {
  for (const operation of operations) {
    const result = evaluateLoyaltyOperation(
      "INVALID" as LoyaltyProgramStatus,
      operation,
    );

    assert.equal(result.success, false);
  }
});

test("rejects unsupported operations", () => {
  for (const status of ["DRAFT", "ACTIVE", "PAUSED"] as const) {
    const result = evaluateLoyaltyOperation(
      status,
      "INVALID" as LoyaltyOperation,
    );

    assert.equal(result.success, false);
  }
});

test("boolean permission helper returns correct results", () => {
  assert.equal(canPerformLoyaltyOperation("ACTIVE", "ENROLL"), true);

  assert.equal(canPerformLoyaltyOperation("DRAFT", "ENROLL"), false);

  assert.equal(canPerformLoyaltyOperation("PAUSED", "REDEEM_REWARD"), true);

  assert.equal(canPerformLoyaltyOperation("PAUSED", "EARN_STAMP"), false);

  assert.equal(canPerformLoyaltyOperation(null, "VIEW_CARD"), false);
});
