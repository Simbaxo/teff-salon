import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeLoyaltyMemberLockIds } from "../src/lib/loyalty/locks";

test("sorts membership locks in ascending order", () => {
  assert.deepEqual(normalizeLoyaltyMemberLockIds([5, 2, 9, 1]), [1, 2, 5, 9]);
});

test("removes duplicate membership identifiers", () => {
  assert.deepEqual(normalizeLoyaltyMemberLockIds([3, 1, 3, 2, 1]), [1, 2, 3]);
});

test("supports a single membership lock", () => {
  assert.deepEqual(normalizeLoyaltyMemberLockIds([10]), [10]);
});

test("supports an empty membership collection", () => {
  assert.deepEqual(normalizeLoyaltyMemberLockIds([]), []);
});

test("does not mutate the original membership collection", () => {
  const memberIds = [5, 3, 1, 3];

  normalizeLoyaltyMemberLockIds(memberIds);

  assert.deepEqual(memberIds, [5, 3, 1, 3]);
});

test("rejects zero membership identifiers", () => {
  assert.throws(
    () => normalizeLoyaltyMemberLockIds([0]),
    /LOYALTY_INVALID_MEMBER_ID/,
  );
});

test("rejects negative membership identifiers", () => {
  assert.throws(
    () => normalizeLoyaltyMemberLockIds([-1]),
    /LOYALTY_INVALID_MEMBER_ID/,
  );
});

test("rejects fractional membership identifiers", () => {
  assert.throws(
    () => normalizeLoyaltyMemberLockIds([1.5]),
    /LOYALTY_INVALID_MEMBER_ID/,
  );
});

test("rejects nonfinite membership identifiers", () => {
  for (const memberId of [NaN, Infinity, -Infinity]) {
    assert.throws(
      () => normalizeLoyaltyMemberLockIds([memberId]),
      /LOYALTY_INVALID_MEMBER_ID/,
    );
  }
});

test("rejects membership identifiers exceeding PostgreSQL limits", () => {
  assert.throws(
    () => normalizeLoyaltyMemberLockIds([2_147_483_648]),
    /LOYALTY_INVALID_MEMBER_ID/,
  );
});

test("accepts the maximum PostgreSQL integer identifier", () => {
  assert.deepEqual(
    normalizeLoyaltyMemberLockIds([2_147_483_647, 1]),
    [1, 2_147_483_647],
  );
});

test("rejects a collection containing an invalid identifier", () => {
  assert.throws(
    () => normalizeLoyaltyMemberLockIds([1, 2, 0, 3]),
    /LOYALTY_INVALID_MEMBER_ID/,
  );
});
