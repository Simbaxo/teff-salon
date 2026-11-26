import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma } from "../src/generated/prisma/client";

import {
  evaluateLoyaltyReviewRestrictions,
  loadLoyaltyReviewRestrictions,
  isLoyaltyRewardRestricted,
  type LoyaltyPendingReview,
  type LoyaltyReviewRestrictionInput,
} from "../src/lib/loyalty/review-restrictions";

function createReview(
  changes: Partial<LoyaltyPendingReview> = {},
): LoyaltyPendingReview {
  return {
    id: 1,
    memberId: 1,
    saleId: 500,

    rewardId: 100,
    stampId: null,
    redemptionId: 20,

    type: "WELCOME_REFUND_VERIFICATION",

    ...changes,
  };
}

function evaluate(
  reviews: LoyaltyPendingReview[] = [],
  input: LoyaltyReviewRestrictionInput = {
    memberId: 1,
  },
) {
  return evaluateLoyaltyReviewRestrictions(reviews, input);
}

// Memberships without pending reviews.

test("allows normal loyalty operations without pending cases", () => {
  const result = evaluate();

  assert.deepEqual(result, {
    pendingCaseIds: [],

    restrictedRewardIds: [],
    restrictedStampIds: [],
    restrictedRedemptionIds: [],

    saleRequiresReview: false,

    blockStampAccumulation: false,
    blockMilestoneIssuance: false,
    blockAllRedemptions: false,
    blockWelcomeIssuance: false,
  });
});

test("allows unrestricted rewards without pending cases", () => {
  assert.equal(isLoyaltyRewardRestricted(evaluate(), 100), false);
});

// Welcome refund verification.

test("restricts the affected welcome reward", () => {
  const result = evaluate([createReview()]);

  assert.deepEqual(result.restrictedRewardIds, [100]);

  assert.equal(isLoyaltyRewardRestricted(result, 100), true);
});

test("preserves unrelated valid rewards during welcome verification", () => {
  const result = evaluate([createReview()]);

  assert.equal(isLoyaltyRewardRestricted(result, 101), false);

  assert.equal(result.blockAllRedemptions, false);
});

test("blocks new welcome issuance during welcome refund verification", () => {
  const result = evaluate([createReview()]);

  assert.equal(result.blockWelcomeIssuance, true);
});

test("preserves ordinary stamp operations during welcome verification", () => {
  const result = evaluate([createReview()]);

  assert.equal(result.blockStampAccumulation, false);
  assert.equal(result.blockMilestoneIssuance, false);
});

// Partial refunds and blocked restoration.

test("restricts rewards involved in partial refund reviews", () => {
  const result = evaluate([
    createReview({
      type: "PARTIAL_REFUND",
    }),
  ]);

  assert.deepEqual(result.restrictedRewardIds, [100]);
  assert.deepEqual(result.restrictedRedemptionIds, [20]);

  assert.equal(result.blockAllRedemptions, false);
});

test("preserves unrelated rewards during partial refund review", () => {
  const result = evaluate([
    createReview({
      type: "PARTIAL_REFUND",
    }),
  ]);

  assert.equal(isLoyaltyRewardRestricted(result, 101), false);
});

test("restricts rewards with blocked restoration cases", () => {
  const result = evaluate([
    createReview({
      type: "REWARD_RESTORATION_BLOCKED",
    }),
  ]);

  assert.equal(isLoyaltyRewardRestricted(result, 100), true);
});

test("blocked restoration does not automatically suspend membership", () => {
  const result = evaluate([
    createReview({
      type: "REWARD_RESTORATION_BLOCKED",
    }),
  ]);

  assert.equal(result.blockAllRedemptions, false);
  assert.equal(result.blockStampAccumulation, false);
});

// Invalidated milestone rewards.

test("restricts all referenced invalidated reward records", () => {
  const result = evaluate([
    createReview({
      type: "REDEEMED_REWARD_INVALIDATED",
      stampId: 5,
    }),
  ]);

  assert.deepEqual(result.restrictedRewardIds, [100]);
  assert.deepEqual(result.restrictedStampIds, [5]);
  assert.deepEqual(result.restrictedRedemptionIds, [20]);
});

test("invalidated reward reviews preserve unrelated reward eligibility", () => {
  const result = evaluate([
    createReview({
      type: "REDEEMED_REWARD_INVALIDATED",
      stampId: 5,
    }),
  ]);

  assert.equal(isLoyaltyRewardRestricted(result, 101), false);
});

// Inconsistent membership activity.

test("blocks new stamps when membership activity is inconsistent", () => {
  const result = evaluate([
    createReview({
      type: "INCONSISTENT_ACTIVITY",

      rewardId: null,
      redemptionId: null,
    }),
  ]);

  assert.equal(result.blockStampAccumulation, true);
});

test("blocks milestone issuance when membership activity is inconsistent", () => {
  const result = evaluate([
    createReview({
      type: "INCONSISTENT_ACTIVITY",

      rewardId: null,
      redemptionId: null,
    }),
  ]);

  assert.equal(result.blockMilestoneIssuance, true);
});

test("blocks all redemptions when the affected reward cannot be identified", () => {
  const result = evaluate([
    createReview({
      type: "INCONSISTENT_ACTIVITY",

      rewardId: null,
      redemptionId: null,
    }),
  ]);

  assert.equal(result.blockAllRedemptions, true);

  assert.equal(isLoyaltyRewardRestricted(result, 100), true);

  assert.equal(isLoyaltyRewardRestricted(result, 101), true);
});

test("applies targeted reward restrictions when inconsistent activity identifies a reward", () => {
  const result = evaluate([
    createReview({
      type: "INCONSISTENT_ACTIVITY",
    }),
  ]);

  assert.equal(result.blockAllRedemptions, false);

  assert.equal(isLoyaltyRewardRestricted(result, 100), true);

  assert.equal(isLoyaltyRewardRestricted(result, 101), false);
});

// Ambiguous customer attribution.

test("blocks welcome issuance when member attribution is uncertain", () => {
  const result = evaluate([
    createReview({
      type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

      rewardId: null,
      redemptionId: null,
    }),
  ]);

  assert.equal(result.blockWelcomeIssuance, true);
});

test("blocks loyalty activity for a sale with unknown attribution", () => {
  const result = evaluate(
    [
      createReview({
        type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

        memberId: null,
        rewardId: null,
        stampId: null,
        redemptionId: null,
      }),
    ],
    {
      memberId: 1,
      saleId: 500,
    },
  );

  assert.equal(result.saleRequiresReview, true);
  assert.equal(result.blockStampAccumulation, true);
  assert.equal(result.blockAllRedemptions, true);
});

test("does not assign unknown-member restrictions to an identified member", () => {
  const result = evaluate(
    [
      createReview({
        type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

        memberId: null,
        rewardId: null,
        redemptionId: null,
      }),
    ],
    {
      memberId: 1,
      saleId: 500,
    },
  );

  assert.deepEqual(result.restrictedRewardIds, []);
  assert.deepEqual(result.restrictedStampIds, []);
  assert.deepEqual(result.restrictedRedemptionIds, []);

  assert.equal(result.blockWelcomeIssuance, false);
});

// Manual stamp reviews.

test("restricts the affected manual stamp", () => {
  const result = evaluate([
    createReview({
      type: "MANUAL_STAMP_REVIEW",

      stampId: 5,
      rewardId: null,
      redemptionId: null,
    }),
  ]);

  assert.deepEqual(result.restrictedStampIds, [5]);
});

test("blocks milestone issuance while a manual stamp is disputed", () => {
  const result = evaluate([
    createReview({
      type: "MANUAL_STAMP_REVIEW",

      stampId: 5,
      rewardId: null,
      redemptionId: null,
    }),
  ]);

  assert.equal(result.blockMilestoneIssuance, true);
});

test("manual stamp review preserves unrelated existing rewards", () => {
  const result = evaluate([
    createReview({
      type: "MANUAL_STAMP_REVIEW",

      stampId: 5,
      rewardId: null,
      redemptionId: null,
    }),
  ]);

  assert.equal(isLoyaltyRewardRestricted(result, 101), false);

  assert.equal(result.blockStampAccumulation, false);
});

// Sale-specific restrictions.

test("blocks redemption for a sale with any pending review", () => {
  const result = evaluate([createReview()], {
    memberId: 1,
    saleId: 500,
  });

  assert.equal(result.saleRequiresReview, true);
  assert.equal(result.blockAllRedemptions, true);
});

test("does not apply sale restrictions to a different sale", () => {
  const result = evaluate([createReview()], {
    memberId: 1,
    saleId: 501,
  });

  assert.equal(result.saleRequiresReview, false);
  assert.equal(result.blockAllRedemptions, false);
});

test("shared sale reviews block the sale without restricting another member's rewards", () => {
  const result = evaluate(
    [
      createReview({
        memberId: 2,
        rewardId: 200,
      }),
    ],
    {
      memberId: 1,
      saleId: 500,
    },
  );

  assert.equal(result.saleRequiresReview, true);
  assert.equal(result.blockAllRedemptions, true);

  assert.deepEqual(result.restrictedRewardIds, []);
  assert.equal(result.blockWelcomeIssuance, false);
});

// Multiple pending reviews.

test("combines restrictions from multiple review cases", () => {
  const result = evaluate([
    createReview(),

    createReview({
      id: 2,
      type: "MANUAL_STAMP_REVIEW",

      stampId: 5,
      rewardId: null,
      redemptionId: null,
    }),
  ]);

  assert.deepEqual(result.pendingCaseIds, [1, 2]);
  assert.deepEqual(result.restrictedRewardIds, [100]);
  assert.deepEqual(result.restrictedStampIds, [5]);

  assert.equal(result.blockWelcomeIssuance, true);
  assert.equal(result.blockMilestoneIssuance, true);
});

test("deduplicates repeated affected reward identifiers", () => {
  const result = evaluate([
    createReview(),

    createReview({
      id: 2,
    }),
  ]);

  assert.deepEqual(result.pendingCaseIds, [1, 2]);
  assert.deepEqual(result.restrictedRewardIds, [100]);
  assert.deepEqual(result.restrictedRedemptionIds, [20]);
});

test("returns deterministically sorted restriction identifiers", () => {
  const result = evaluate([
    createReview({
      id: 3,
      rewardId: 300,
      redemptionId: 30,
    }),

    createReview({
      id: 1,
      rewardId: 100,
      redemptionId: 10,
    }),

    createReview({
      id: 2,
      rewardId: 200,
      redemptionId: 20,
    }),
  ]);

  assert.deepEqual(result.pendingCaseIds, [1, 2, 3]);

  assert.deepEqual(result.restrictedRewardIds, [100, 200, 300]);

  assert.deepEqual(result.restrictedRedemptionIds, [10, 20, 30]);
});

test("restriction evaluation does not mutate review records", () => {
  const reviews = [
    createReview(),
    createReview({
      id: 2,
      rewardId: 200,
    }),
  ];

  const before = structuredClone(reviews);

  evaluate(reviews);

  assert.deepEqual(reviews, before);
});

// Invalid restriction input.

const invalidIds = [0, -1, 1.5, NaN, Infinity, 2_147_483_648];

test("rejects invalid membership identifiers", () => {
  for (const memberId of invalidIds) {
    assert.throws(
      () => evaluate([], { memberId }),
      /LOYALTY_INVALID_REVIEW_RESTRICTION_MEMBER/,
    );
  }
});

test("rejects invalid sale identifiers", () => {
  for (const saleId of invalidIds) {
    assert.throws(
      () =>
        evaluate([], {
          memberId: 1,
          saleId,
        }),
      /LOYALTY_INVALID_REVIEW_RESTRICTION_SALE/,
    );
  }
});

test("rejects invalid reward identifiers during restriction checks", () => {
  const result = evaluate();

  for (const rewardId of invalidIds) {
    assert.throws(
      () => isLoyaltyRewardRestricted(result, rewardId),
      /LOYALTY_INVALID_RESTRICTED_REWARD_ID/,
    );
  }
});

test("rejects invalid pending case identifiers", () => {
  for (const id of invalidIds) {
    assert.throws(
      () => evaluate([createReview({ id })]),
      /LOYALTY_INVALID_PENDING_REVIEW_IDENTITY/,
    );
  }
});

test("rejects invalid persisted sale identifiers", () => {
  for (const saleId of invalidIds) {
    assert.throws(
      () => evaluate([createReview({ saleId })]),
      /LOYALTY_INVALID_PENDING_REVIEW_IDENTITY/,
    );
  }
});

test("rejects invalid persisted loyalty references", () => {
  for (const field of ["rewardId", "stampId", "redemptionId"] as const) {
    for (const value of invalidIds) {
      assert.throws(
        () =>
          evaluate([
            createReview({
              [field]: value,
            }),
          ]),
        /LOYALTY_INVALID_PENDING_REVIEW_REFERENCE/,
      );
    }
  }
});

test("rejects unrelated membership and sale reviews", () => {
  assert.throws(
    () =>
      evaluate(
        [
          createReview({
            memberId: 2,
            saleId: 501,
          }),
        ],
        {
          memberId: 1,
          saleId: 500,
        },
      ),
    /LOYALTY_UNRELATED_PENDING_REVIEW/,
  );
});

// Malformed persisted review protection.

test("rejects non-ambiguous cases without an identified membership", () => {
  assert.throws(
    () =>
      evaluate(
        [
          createReview({
            memberId: null,
          }),
        ],
        {
          memberId: 1,
          saleId: 500,
        },
      ),
    /LOYALTY_INCONSISTENT_PENDING_REVIEW/,
  );
});

test("rejects unknown-member cases containing reward references", () => {
  assert.throws(
    () =>
      evaluate(
        [
          createReview({
            type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

            memberId: null,
            redemptionId: null,
          }),
        ],
        {
          memberId: 1,
          saleId: 500,
        },
      ),
    /LOYALTY_INCONSISTENT_PENDING_REVIEW/,
  );
});

test("rejects missing reward references in reward-related reviews", () => {
  for (const type of [
    "PARTIAL_REFUND",
    "WELCOME_REFUND_VERIFICATION",
    "REWARD_RESTORATION_BLOCKED",
    "REDEEMED_REWARD_INVALIDATED",
  ] as const) {
    assert.throws(
      () =>
        evaluate([
          createReview({
            type,
            rewardId: null,
          }),
        ]),
      /LOYALTY_INCONSISTENT_PENDING_REVIEW/,
    );
  }
});

test("rejects missing redemption references in reward-related reviews", () => {
  for (const type of [
    "PARTIAL_REFUND",
    "WELCOME_REFUND_VERIFICATION",
    "REWARD_RESTORATION_BLOCKED",
    "REDEEMED_REWARD_INVALIDATED",
  ] as const) {
    assert.throws(
      () =>
        evaluate([
          createReview({
            type,
            redemptionId: null,
          }),
        ]),
      /LOYALTY_INCONSISTENT_PENDING_REVIEW/,
    );
  }
});

test("rejects invalidated milestone reviews without a stamp reference", () => {
  assert.throws(
    () =>
      evaluate([
        createReview({
          type: "REDEEMED_REWARD_INVALIDATED",
          stampId: null,
        }),
      ]),
    /LOYALTY_INCONSISTENT_PENDING_REVIEW/,
  );
});

test("rejects manual stamp reviews without a stamp reference", () => {
  assert.throws(
    () =>
      evaluate([
        createReview({
          type: "MANUAL_STAMP_REVIEW",
          stampId: null,
        }),
      ]),
    /LOYALTY_INCONSISTENT_PENDING_REVIEW/,
  );
});

test("rejects unsupported persisted review categories", () => {
  assert.throws(
    () =>
      evaluate([
        createReview({
          type: "UNKNOWN" as LoyaltyPendingReview["type"],
        }),
      ]),
    /LOYALTY_UNKNOWN_PENDING_REVIEW_TYPE/,
  );
});

// Read-only repository behavior.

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
          throw new Error("Simulated restriction lookup failure");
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

test("loads restrictions using one database query", async () => {
  const db = createMockTransaction([createReview()]);

  const result = await loadLoyaltyReviewRestrictions(db.tx, {
    memberId: 1,
  });

  assert.equal(db.calls.length, 1);
  assert.deepEqual(result.restrictedRewardIds, [100]);
});

test("queries only pending cases in the loyalty program", async () => {
  const db = createMockTransaction();

  await loadLoyaltyReviewRestrictions(db.tx, {
    memberId: 1,
  });

  assert.deepEqual(db.calls[0].where, {
    programId: 1,
    status: "PENDING",

    OR: [{ memberId: 1 }],
  });
});

test("includes sale-specific reviews when a sale identifier is supplied", async () => {
  const db = createMockTransaction();

  await loadLoyaltyReviewRestrictions(db.tx, {
    memberId: 1,
    saleId: 500,
  });

  assert.deepEqual(db.calls[0].where, {
    programId: 1,
    status: "PENDING",

    OR: [{ memberId: 1 }, { saleId: 500 }],
  });
});

test("selects only fields required for restriction evaluation", async () => {
  const db = createMockTransaction();

  await loadLoyaltyReviewRestrictions(db.tx, {
    memberId: 1,
  });

  assert.deepEqual(db.calls[0].select, {
    id: true,
    memberId: true,
    saleId: true,

    rewardId: true,
    stampId: true,
    redemptionId: true,

    type: true,
  });
});

test("loads review cases in deterministic order", async () => {
  const db = createMockTransaction();

  await loadLoyaltyReviewRestrictions(db.tx, {
    memberId: 1,
  });

  assert.deepEqual(db.calls[0].orderBy, {
    id: "asc",
  });
});

test("rejects invalid inputs before performing database queries", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      loadLoyaltyReviewRestrictions(db.tx, {
        memberId: 0,
      }),
    /LOYALTY_INVALID_REVIEW_RESTRICTION_MEMBER/,
  );

  assert.equal(db.calls.length, 0);
});

test("propagates restriction lookup failures instead of allowing unrestricted activity", async () => {
  const db = createMockTransaction([], true);

  await assert.rejects(
    () =>
      loadLoyaltyReviewRestrictions(db.tx, {
        memberId: 1,
      }),
    /Simulated restriction lookup failure/,
  );
});
