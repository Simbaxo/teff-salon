import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma } from "../src/generated/prisma/client";

import type { LoyaltyPendingReview } from "../src/lib/loyalty/review-restrictions";

import {
  normalizeLoyaltyHistoricalSaleIds,
  loadLoyaltyHistoricalReviewRestrictions,
  isLoyaltyHistoricalSaleRestricted,
} from "../src/lib/loyalty/historical-review-restrictions";

function createReview(
  changes: Partial<LoyaltyPendingReview> = {},
): LoyaltyPendingReview {
  return {
    id: 1,
    memberId: null,
    saleId: 400,

    rewardId: null,
    stampId: null,
    redemptionId: null,

    type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

    ...changes,
  };
}

function createMockTransaction(
  reviews: LoyaltyPendingReview[] = [],
  failRead = false,
) {
  const calls: Prisma.LoyaltyReviewCaseFindManyArgs[] = [];

  const tx = {
    loyaltyReviewCase: {
      findMany: async (args: Prisma.LoyaltyReviewCaseFindManyArgs) => {
        calls.push(structuredClone(args));

        if (failRead) {
          throw new Error("Simulated historical restriction lookup failure");
        }

        return structuredClone(reviews);
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
  };
}

function load(
  db: ReturnType<typeof createMockTransaction>,
  saleIds: readonly number[] = [400],
) {
  return loadLoyaltyHistoricalReviewRestrictions(db.tx, {
    saleIds,
  });
}

// Historical sale identifier normalization.

test("normalizes an empty historical sale collection", () => {
  assert.deepEqual(normalizeLoyaltyHistoricalSaleIds([]), []);
});

test("preserves a single historical sale identifier", () => {
  assert.deepEqual(normalizeLoyaltyHistoricalSaleIds([400]), [400]);
});

test("sorts historical sale identifiers deterministically", () => {
  assert.deepEqual(
    normalizeLoyaltyHistoricalSaleIds([403, 401, 405, 402, 404]),
    [401, 402, 403, 404, 405],
  );
});

test("deduplicates repeated historical sale identifiers", () => {
  assert.deepEqual(
    normalizeLoyaltyHistoricalSaleIds([400, 401, 400, 402, 401]),
    [400, 401, 402],
  );
});

test("does not mutate the supplied historical sale collection", () => {
  const saleIds = [403, 401, 402, 401];

  const before = structuredClone(saleIds);

  normalizeLoyaltyHistoricalSaleIds(saleIds);

  assert.deepEqual(saleIds, before);
});

test("accepts the maximum PostgreSQL integer identifier", () => {
  assert.deepEqual(
    normalizeLoyaltyHistoricalSaleIds([2_147_483_647]),
    [2_147_483_647],
  );
});

test("rejects invalid historical sale collections", () => {
  assert.throws(
    () => normalizeLoyaltyHistoricalSaleIds(null as unknown as number[]),
    /LOYALTY_INVALID_HISTORICAL_SALE_COLLECTION/,
  );
});

const invalidIds = [0, -1, 1.5, NaN, Infinity, 2_147_483_648];

test("rejects invalid historical sale identifiers", () => {
  for (const saleId of invalidIds) {
    assert.throws(
      () => normalizeLoyaltyHistoricalSaleIds([saleId]),
      /LOYALTY_INVALID_HISTORICAL_REVIEW_SALE_ID/,
    );
  }
});

test("rejects collections containing a mixture of valid and invalid identifiers", () => {
  assert.throws(
    () => normalizeLoyaltyHistoricalSaleIds([400, 401, -1, 402]),
    /LOYALTY_INVALID_HISTORICAL_REVIEW_SALE_ID/,
  );
});

// Unrestricted historical activity.

test("empty historical sale collections require no database queries", async () => {
  const db = createMockTransaction([], true);

  const result = await load(db, []);

  assert.deepEqual(result, {
    requiresOwnerReview: false,
    pendingCaseIds: [],
    restrictedSaleIds: [],
  });

  assert.equal(db.calls.length, 0);
});

test("historical sales without pending reviews remain unrestricted", async () => {
  const db = createMockTransaction();

  const result = await load(db, [400, 401, 402]);

  assert.deepEqual(result, {
    requiresOwnerReview: false,
    pendingCaseIds: [],
    restrictedSaleIds: [],
  });

  assert.equal(db.calls.length, 1);
});

// Unknown-member attribution reviews.

test("detects pending historical reviews without an identified member", async () => {
  const db = createMockTransaction([createReview()]);

  const result = await load(db);

  assert.equal(result.requiresOwnerReview, true);

  assert.deepEqual(result.pendingCaseIds, [1]);

  assert.deepEqual(result.restrictedSaleIds, [400]);
});

test("detects disputed sales supporting a milestone reward", async () => {
  const db = createMockTransaction([
    createReview({
      saleId: 403,
    }),
  ]);

  const result = await load(db, [401, 402, 403, 404, 405]);

  assert.equal(result.requiresOwnerReview, true);

  assert.deepEqual(result.restrictedSaleIds, [403]);
});

test("does not mark unrelated supplied sales as restricted", async () => {
  const db = createMockTransaction([
    createReview({
      saleId: 403,
    }),
  ]);

  const result = await load(db, [401, 402, 403, 404, 405]);

  assert.equal(isLoyaltyHistoricalSaleRestricted(result, 403), true);

  for (const saleId of [401, 402, 404, 405]) {
    assert.equal(isLoyaltyHistoricalSaleRestricted(result, saleId), false);
  }
});

// Identified-member review cases.

test("detects historical reviews with an identified member", async () => {
  const db = createMockTransaction([
    createReview({
      memberId: 1,
    }),
  ]);

  const result = await load(db);

  assert.equal(result.requiresOwnerReview, true);

  assert.deepEqual(result.restrictedSaleIds, [400]);
});

test("detects historical partial refund investigations", async () => {
  const db = createMockTransaction([
    createReview({
      memberId: 1,

      rewardId: 100,
      redemptionId: 20,

      type: "PARTIAL_REFUND",
    }),
  ]);

  const result = await load(db);

  assert.equal(result.requiresOwnerReview, true);
});

test("detects historical invalidated reward investigations", async () => {
  const db = createMockTransaction([
    createReview({
      memberId: 1,

      rewardId: 100,
      stampId: 5,
      redemptionId: 20,

      type: "REDEEMED_REWARD_INVALIDATED",
    }),
  ]);

  const result = await load(db);

  assert.equal(result.requiresOwnerReview, true);
});

// Multiple pending historical reviews.

test("combines restrictions from multiple historical sales", async () => {
  const db = createMockTransaction([
    createReview({
      id: 1,
      saleId: 401,
    }),

    createReview({
      id: 2,
      saleId: 403,
    }),
  ]);

  const result = await load(db, [401, 402, 403, 404, 405]);

  assert.deepEqual(result.pendingCaseIds, [1, 2]);

  assert.deepEqual(result.restrictedSaleIds, [401, 403]);
});

test("deduplicates multiple pending cases involving the same sale", async () => {
  const db = createMockTransaction([
    createReview({
      id: 1,
    }),

    createReview({
      id: 2,
    }),
  ]);

  const result = await load(db);

  assert.deepEqual(result.pendingCaseIds, [1, 2]);

  assert.deepEqual(result.restrictedSaleIds, [400]);
});

test("returns deterministically sorted review and sale identifiers", async () => {
  const db = createMockTransaction([
    createReview({
      id: 3,
      saleId: 405,
    }),

    createReview({
      id: 1,
      saleId: 401,
    }),

    createReview({
      id: 2,
      saleId: 403,
    }),
  ]);

  const result = await load(db, [405, 401, 403]);

  assert.deepEqual(result.pendingCaseIds, [1, 2, 3]);

  assert.deepEqual(result.restrictedSaleIds, [401, 403, 405]);
});

test("combines identified and unidentified membership reviews", async () => {
  const db = createMockTransaction([
    createReview({
      id: 1,
      memberId: null,
      saleId: 401,
    }),

    createReview({
      id: 2,
      memberId: 1,
      saleId: 402,

      type: "INCONSISTENT_ACTIVITY",
    }),
  ]);

  const result = await load(db, [401, 402]);

  assert.equal(result.requiresOwnerReview, true);

  assert.deepEqual(result.pendingCaseIds, [1, 2]);

  assert.deepEqual(result.restrictedSaleIds, [401, 402]);
});

// Database query structure.

test("loads all relevant historical reviews using one database query", async () => {
  const db = createMockTransaction();

  await load(db, [401, 402, 403, 404, 405]);

  assert.equal(db.calls.length, 1);
});

test("queries only pending cases in the singleton loyalty program", async () => {
  const db = createMockTransaction();

  await load(db, [400, 401]);

  assert.deepEqual(db.calls[0].where, {
    programId: 1,
    status: "PENDING",

    saleId: {
      in: [400, 401],
    },
  });
});

test("normalizes historical identifiers before querying the database", async () => {
  const db = createMockTransaction();

  await load(db, [403, 401, 403, 402]);

  assert.deepEqual(db.calls[0].where, {
    programId: 1,
    status: "PENDING",

    saleId: {
      in: [401, 402, 403],
    },
  });
});

test("does not require an assigned membership when querying historical reviews", async () => {
  const db = createMockTransaction();

  await load(db);

  assert.equal(db.calls[0].where?.memberId, undefined);
});

test("selects only fields required for historical restriction evaluation", async () => {
  const db = createMockTransaction();

  await load(db);

  assert.deepEqual(db.calls[0].select, {
    id: true,
    saleId: true,
    memberId: true,

    rewardId: true,
    stampId: true,
    redemptionId: true,

    type: true,
  });
});

test("loads historical reviews in deterministic order", async () => {
  const db = createMockTransaction();

  await load(db);

  assert.deepEqual(db.calls[0].orderBy, {
    id: "asc",
  });
});

// Persisted review integrity.

test("rejects reviews involving sales outside the requested collection", async () => {
  const db = createMockTransaction([
    createReview({
      saleId: 999,
    }),
  ]);

  await assert.rejects(
    () => load(db, [400, 401]),
    /LOYALTY_UNRELATED_HISTORICAL_REVIEW/,
  );
});

test("rejects invalid persisted historical review identifiers", async () => {
  for (const id of invalidIds) {
    const db = createMockTransaction([createReview({ id })]);

    await assert.rejects(
      () => load(db),
      /LOYALTY_INVALID_HISTORICAL_REVIEW_IDENTITY/,
    );
  }
});

test("rejects invalid persisted historical sale identifiers", async () => {
  for (const saleId of invalidIds) {
    const db = createMockTransaction([createReview({ saleId })]);

    await assert.rejects(
      () => load(db),
      /LOYALTY_INVALID_HISTORICAL_REVIEW_IDENTITY/,
    );
  }
});

test("rejects invalid persisted loyalty record references", async () => {
  for (const field of [
    "memberId",
    "rewardId",
    "stampId",
    "redemptionId",
  ] as const) {
    for (const value of invalidIds) {
      const db = createMockTransaction([
        createReview({
          [field]: value,
        }),
      ]);

      await assert.rejects(
        () => load(db),
        /LOYALTY_INVALID_HISTORICAL_REVIEW_REFERENCE/,
      );
    }
  }
});

test("rejects unknown-member reviews with unsupported attribution categories", async () => {
  const db = createMockTransaction([
    createReview({
      type: "INCONSISTENT_ACTIVITY",
    }),
  ]);

  await assert.rejects(
    () => load(db),
    /LOYALTY_INCONSISTENT_HISTORICAL_REVIEW/,
  );
});

test("rejects unknown-member reviews containing loyalty record references", async () => {
  for (const field of ["rewardId", "stampId", "redemptionId"] as const) {
    const db = createMockTransaction([
      createReview({
        [field]: 100,
      }),
    ]);

    await assert.rejects(
      () => load(db),
      /LOYALTY_INCONSISTENT_HISTORICAL_REVIEW/,
    );
  }
});

// Failure handling and read-only behavior.

test("rejects invalid sale identifiers before performing database queries", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => load(db, [400, -1]),
    /LOYALTY_INVALID_HISTORICAL_REVIEW_SALE_ID/,
  );

  assert.equal(db.calls.length, 0);
});

test("historical restriction lookup failures do not silently allow activity", async () => {
  const db = createMockTransaction([], true);

  await assert.rejects(
    () => load(db),
    /Simulated historical restriction lookup failure/,
  );
});

test("rejects invalid identifiers during individual historical sale checks", async () => {
  const db = createMockTransaction();

  const restrictions = await load(db);

  for (const saleId of invalidIds) {
    assert.throws(
      () => isLoyaltyHistoricalSaleRestricted(restrictions, saleId),
      /LOYALTY_INVALID_HISTORICAL_REVIEW_SALE_ID/,
    );
  }
});

test("repeated historical restriction lookups return identical results", async () => {
  const db = createMockTransaction([createReview()]);

  const first = await load(db);
  const second = await load(db);

  assert.deepEqual(first, second);
});

test("historical restriction evaluation does not mutate supplied sale identifiers", async () => {
  const db = createMockTransaction([createReview()]);

  const saleIds = [402, 400, 401, 400];

  const before = structuredClone(saleIds);

  await load(db, saleIds);

  assert.deepEqual(saleIds, before);
});

test("historical restriction evaluation does not mutate review fixtures", async () => {
  const reviews = [createReview()];

  const before = structuredClone(reviews);

  const db = createMockTransaction(reviews);

  await load(db);

  assert.deepEqual(reviews, before);
});
