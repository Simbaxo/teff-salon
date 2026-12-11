import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LOYALTY_REVIEW_CASE_TYPES,
  prepareLoyaltyReviewCase,
  type LoyaltyReviewCaseInput,
} from "../src/lib/loyalty/review-case-validation";

const now = new Date("2026-11-25T18:00:00.000Z");

function createInput(
  changes: Partial<LoyaltyReviewCaseInput> = {},
): LoyaltyReviewCaseInput {
  return {
    memberId: 1,
    saleId: 500,

    rewardId: 100,
    stampId: null,
    redemptionId: 20,

    type: "WELCOME_REFUND_VERIFICATION",

    reason: "Financial refund verification required",

    correctedEligibleAmount: 0,
    fullyRefunded: true,

    programVersion: 1,
    actorUserId: 8,

    now,

    ...changes,
  };
}

function prepare(changes: Partial<LoyaltyReviewCaseInput> = {}) {
  return prepareLoyaltyReviewCase(createInput(changes));
}

// Valid review case preparation.

test("prepares a pending administrative review case", () => {
  const result = prepare();

  assert.equal(result.programId, 1);
  assert.equal(result.memberId, 1);
  assert.equal(result.saleId, 500);

  assert.equal(result.status, "PENDING");

  assert.equal(result.type, "WELCOME_REFUND_VERIFICATION");
});

test("preserves affected loyalty record references", () => {
  const result = prepare();

  assert.equal(result.rewardId, 100);
  assert.equal(result.redemptionId, 20);
  assert.equal(result.stampId, null);
});

test("preserves the responsible staff member", () => {
  const result = prepare();

  assert.equal(result.createdByUserId, 8);
});

test("supports automatically generated review cases", () => {
  const result = prepare({
    actorUserId: null,
  });

  assert.equal(result.createdByUserId, null);
});

test("normalizes omitted optional references to null", () => {
  const result = prepare({
    type: "INCONSISTENT_ACTIVITY",

    rewardId: undefined,
    stampId: undefined,
    redemptionId: undefined,
    actorUserId: undefined,
  });

  assert.equal(result.rewardId, null);
  assert.equal(result.stampId, null);
  assert.equal(result.redemptionId, null);
  assert.equal(result.createdByUserId, null);
});

test("preserves the current configuration version", () => {
  const result = prepare({
    programVersion: 3,
  });

  assert.equal(result.programVersion, 3);
});

test("normalizes surrounding whitespace in review reasons", () => {
  const result = prepare({
    reason: "  Financial verification required  ",
  });

  assert.equal(result.reason, "Financial verification required");
});

test("preserves declared financial correction context", () => {
  const result = prepare();

  assert.deepEqual(result.metadata, {
    correctedEligibleAmount: 0,
    fullyRefunded: true,
  });
});

test("uses a fixed non-sensitive metadata structure", () => {
  const result = prepare();

  assert.deepEqual(Object.keys(result.metadata).sort(), [
    "correctedEligibleAmount",
    "fullyRefunded",
  ]);
});

// Supported review categories.

test("defines all eight supported review categories", () => {
  assert.equal(LOYALTY_REVIEW_CASE_TYPES.length, 8);

  assert.equal(new Set(LOYALTY_REVIEW_CASE_TYPES).size, 8);
});

test("supports invalidated redeemed reward reviews", () => {
  const result = prepare({
    type: "REDEEMED_REWARD_INVALIDATED",

    stampId: 5,
  });

  assert.equal(result.type, "REDEEMED_REWARD_INVALIDATED");

  assert.equal(result.stampId, 5);
});

test("supports partial refund reviews", () => {
  const result = prepare({
    type: "PARTIAL_REFUND",

    fullyRefunded: false,
    correctedEligibleAmount: 50000,
  });

  assert.equal(result.type, "PARTIAL_REFUND");

  assert.deepEqual(result.metadata, {
    correctedEligibleAmount: 50000,
    fullyRefunded: false,
  });
});

test("supports welcome refund verification reviews", () => {
  const result = prepare({
    type: "WELCOME_REFUND_VERIFICATION",
  });

  assert.equal(result.status, "PENDING");
});

test("supports blocked reward restoration reviews", () => {
  const result = prepare({
    type: "REWARD_RESTORATION_BLOCKED",
  });

  assert.equal(result.type, "REWARD_RESTORATION_BLOCKED");
});

test("supports inconsistent membership activity reviews", () => {
  const result = prepare({
    type: "INCONSISTENT_ACTIVITY",

    rewardId: null,
    redemptionId: null,
  });

  assert.equal(result.type, "INCONSISTENT_ACTIVITY");
});

test("supports ambiguous customer attribution without membership", () => {
  const result = prepare({
    type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

    memberId: null,

    rewardId: null,
    stampId: null,
    redemptionId: null,
  });

  assert.equal(result.memberId, null);
  assert.equal(result.saleId, 500);
});

test("supports ambiguous attribution involving an identified membership", () => {
  const result = prepare({
    type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

    rewardId: null,
    redemptionId: null,
  });

  assert.equal(result.memberId, 1);
});

test("supports manual stamp reviews", () => {
  const result = prepare({
    type: "MANUAL_STAMP_REVIEW",

    stampId: 5,
    rewardId: null,
    redemptionId: null,
  });

  assert.equal(result.stampId, 5);
  assert.equal(result.type, "MANUAL_STAMP_REVIEW");
});

// Required category-specific references.

test("invalidated redeemed rewards require a stamp reference", () => {
  assert.throws(
    () =>
      prepare({
        type: "REDEEMED_REWARD_INVALIDATED",
        stampId: null,
      }),
    /LOYALTY_REVIEW_REWARD_REFERENCES_REQUIRED/,
  );
});

test("invalidated redeemed rewards require a reward reference", () => {
  assert.throws(
    () =>
      prepare({
        type: "REDEEMED_REWARD_INVALIDATED",
        stampId: 5,
        rewardId: null,
      }),
    /LOYALTY_REVIEW_REWARD_REFERENCES_REQUIRED/,
  );
});

test("invalidated redeemed rewards require a redemption reference", () => {
  assert.throws(
    () =>
      prepare({
        type: "REDEEMED_REWARD_INVALIDATED",
        stampId: 5,
        redemptionId: null,
      }),
    /LOYALTY_REVIEW_REWARD_REFERENCES_REQUIRED/,
  );
});

test("partial refund reviews require a reward reference", () => {
  assert.throws(
    () =>
      prepare({
        type: "PARTIAL_REFUND",

        fullyRefunded: false,
        correctedEligibleAmount: 50000,

        rewardId: null,
      }),
    /LOYALTY_INVALID_PARTIAL_REFUND_REVIEW/,
  );
});

test("partial refund reviews require a redemption reference", () => {
  assert.throws(
    () =>
      prepare({
        type: "PARTIAL_REFUND",

        fullyRefunded: false,
        correctedEligibleAmount: 50000,

        redemptionId: null,
      }),
    /LOYALTY_INVALID_PARTIAL_REFUND_REVIEW/,
  );
});

test("partial refund reviews cannot declare a full refund", () => {
  assert.throws(
    () =>
      prepare({
        type: "PARTIAL_REFUND",
      }),
    /LOYALTY_INVALID_PARTIAL_REFUND_REVIEW/,
  );
});

test("welcome verification requires a declared full refund", () => {
  assert.throws(
    () =>
      prepare({
        fullyRefunded: false,
        correctedEligibleAmount: 50000,
      }),
    /LOYALTY_INVALID_WELCOME_REFUND_REVIEW/,
  );
});

test("welcome verification requires a reward reference", () => {
  assert.throws(
    () =>
      prepare({
        rewardId: null,
      }),
    /LOYALTY_INVALID_WELCOME_REFUND_REVIEW/,
  );
});

test("welcome verification requires a redemption reference", () => {
  assert.throws(
    () =>
      prepare({
        redemptionId: null,
      }),
    /LOYALTY_INVALID_WELCOME_REFUND_REVIEW/,
  );
});

test("blocked restoration requires a declared full refund", () => {
  assert.throws(
    () =>
      prepare({
        type: "REWARD_RESTORATION_BLOCKED",

        fullyRefunded: false,
        correctedEligibleAmount: 50000,
      }),
    /LOYALTY_RESTORATION_REFERENCES_REQUIRED/,
  );
});

test("blocked restoration requires a reward reference", () => {
  assert.throws(
    () =>
      prepare({
        type: "REWARD_RESTORATION_BLOCKED",
        rewardId: null,
      }),
    /LOYALTY_RESTORATION_REFERENCES_REQUIRED/,
  );
});

test("blocked restoration requires a redemption reference", () => {
  assert.throws(
    () =>
      prepare({
        type: "REWARD_RESTORATION_BLOCKED",
        redemptionId: null,
      }),
    /LOYALTY_RESTORATION_REFERENCES_REQUIRED/,
  );
});

test("manual stamp reviews require a stamp reference", () => {
  assert.throws(
    () =>
      prepare({
        type: "MANUAL_STAMP_REVIEW",

        stampId: null,
      }),
    /LOYALTY_REVIEW_STAMP_REQUIRED/,
  );
});

// Membership and reference integrity.

test("non-ambiguous review categories require membership", () => {
  for (const type of LOYALTY_REVIEW_CASE_TYPES) {
    if (type === "AMBIGUOUS_CUSTOMER_ATTRIBUTION") {
      continue;
    }

    assert.throws(
      () =>
        prepare({
          type,
          memberId: null,
        }),
      /LOYALTY_REVIEW_MEMBER_REQUIRED/,
    );
  }
});

test("unknown membership cannot reference loyalty records", () => {
  for (const field of ["rewardId", "stampId", "redemptionId"] as const) {
    assert.throws(
      () =>
        prepare({
          type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

          memberId: null,

          rewardId: null,
          stampId: null,
          redemptionId: null,

          [field]: 100,
        }),
      /LOYALTY_REVIEW_MEMBER_REQUIRED/,
    );
  }
});

test("rejects invalid triggering sale identifiers", () => {
  for (const saleId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(() => prepare({ saleId }), /LOYALTY_INVALID_REVIEW_SALE_ID/);
  }
});

test("rejects invalid membership identifiers", () => {
  for (const memberId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => prepare({ memberId }),
      /LOYALTY_INVALID_REVIEW_MEMBER_ID/,
    );
  }
});

test("rejects invalid optional loyalty references", () => {
  for (const field of ["rewardId", "stampId", "redemptionId"] as const) {
    for (const value of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
      assert.throws(
        () =>
          prepare({
            [field]: value,
          }),
        /LOYALTY_INVALID_REVIEW_REFERENCE_ID/,
      );
    }
  }
});

test("rejects invalid staff actor identifiers", () => {
  for (const actorUserId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => prepare({ actorUserId }),
      /LOYALTY_INVALID_REVIEW_ACTOR_ID/,
    );
  }
});

test("rejects invalid program revisions", () => {
  for (const programVersion of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => prepare({ programVersion }),
      /LOYALTY_INVALID_PROGRAM_VERSION/,
    );
  }
});

test("rejects invalid review categories", () => {
  assert.throws(
    () =>
      prepare({
        type: "UNKNOWN" as LoyaltyReviewCaseInput["type"],
      }),
    /LOYALTY_INVALID_REVIEW_CASE_TYPE/,
  );
});

// Financial correction validation.

test("rejects negative corrected eligible amounts", () => {
  assert.throws(
    () =>
      prepare({
        correctedEligibleAmount: -1,
      }),
    /LOYALTY_INVALID_REVIEW_FINANCIAL_CONTEXT/,
  );
});

test("rejects fractional corrected eligible amounts", () => {
  assert.throws(
    () =>
      prepare({
        correctedEligibleAmount: 100.5,
      }),
    /LOYALTY_INVALID_REVIEW_FINANCIAL_CONTEXT/,
  );
});

test("rejects nonfinite corrected eligible amounts", () => {
  for (const correctedEligibleAmount of [NaN, Infinity, -Infinity]) {
    assert.throws(
      () =>
        prepare({
          correctedEligibleAmount,
        }),
      /LOYALTY_INVALID_REVIEW_FINANCIAL_CONTEXT/,
    );
  }
});

test("rejects corrected amounts exceeding database integer limits", () => {
  assert.throws(
    () =>
      prepare({
        correctedEligibleAmount: 2_147_483_648,
      }),
    /LOYALTY_INVALID_REVIEW_FINANCIAL_CONTEXT/,
  );
});

test("rejects full refunds with remaining eligible revenue", () => {
  assert.throws(
    () =>
      prepare({
        fullyRefunded: true,
        correctedEligibleAmount: 10000,
      }),
    /LOYALTY_INVALID_REVIEW_FINANCIAL_CONTEXT/,
  );
});

test("rejects nonboolean full refund declarations", () => {
  assert.throws(
    () =>
      prepare({
        fullyRefunded: "true" as unknown as boolean,
      }),
    /LOYALTY_INVALID_REVIEW_FINANCIAL_CONTEXT/,
  );
});

test("supports a partial refund with zero remaining eligible revenue", () => {
  const result = prepare({
    type: "PARTIAL_REFUND",

    fullyRefunded: false,
    correctedEligibleAmount: 0,
  });

  assert.equal(result.metadata.correctedEligibleAmount, 0);

  assert.equal(result.metadata.fullyRefunded, false);
});

// Reason and timestamp validation.

test("rejects empty review explanations", () => {
  for (const reason of ["", " ", "\n\t"]) {
    assert.throws(() => prepare({ reason }), /LOYALTY_INVALID_REVIEW_REASON/);
  }
});

test("rejects excessively long review explanations", () => {
  assert.throws(
    () =>
      prepare({
        reason: "a".repeat(501),
      }),
    /LOYALTY_INVALID_REVIEW_REASON/,
  );
});

test("accepts the maximum supported review explanation length", () => {
  const reason = "a".repeat(500);

  assert.equal(prepare({ reason }).reason, reason);
});

test("rejects nonstring review explanations", () => {
  assert.throws(
    () =>
      prepare({
        reason: null as unknown as string,
      }),
    /LOYALTY_INVALID_REVIEW_REASON/,
  );
});

test("rejects invalid review timestamps", () => {
  assert.throws(
    () =>
      prepare({
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_REVIEW_TIMESTAMP/,
  );
});

// Deterministic review case identifiers.

test("generates a deterministic review case identifier", () => {
  const result = prepare();

  assert.equal(
    result.idempotencyKey,
    "loyalty-review:WELCOME_REFUND_VERIFICATION:1:500:100:none:20:0:full",
  );
});

test("identical review requests produce the same identifier", () => {
  assert.equal(prepare().idempotencyKey, prepare().idempotencyKey);
});

test("later processing timestamps do not change review identifiers", () => {
  const first = prepare();

  const second = prepare({
    now: new Date("2026-11-26T18:00:00.000Z"),
  });

  assert.equal(first.idempotencyKey, second.idempotencyKey);
});

test("different staff actors do not change logical review identifiers", () => {
  const first = prepare({
    actorUserId: 8,
  });

  const second = prepare({
    actorUserId: 9,
  });

  assert.equal(first.idempotencyKey, second.idempotencyKey);
});

test("different review explanations do not change logical identifiers", () => {
  const first = prepare();

  const second = prepare({
    reason: "Additional administrative explanation",
  });

  assert.equal(first.idempotencyKey, second.idempotencyKey);
});

test("configuration changes do not duplicate the same logical review", () => {
  assert.equal(
    prepare({
      programVersion: 1,
    }).idempotencyKey,

    prepare({
      programVersion: 2,
    }).idempotencyKey,
  );
});

test("different sales produce different review identifiers", () => {
  assert.notEqual(
    prepare({
      saleId: 500,
    }).idempotencyKey,

    prepare({
      saleId: 501,
    }).idempotencyKey,
  );
});

test("different members produce different review identifiers", () => {
  assert.notEqual(
    prepare({
      memberId: 1,
    }).idempotencyKey,

    prepare({
      memberId: 2,
    }).idempotencyKey,
  );
});

test("different rewards produce different review identifiers", () => {
  assert.notEqual(
    prepare({
      rewardId: 100,
    }).idempotencyKey,

    prepare({
      rewardId: 101,
    }).idempotencyKey,
  );
});

test("different stamps produce different review identifiers", () => {
  assert.notEqual(
    prepare({
      stampId: 5,
    }).idempotencyKey,

    prepare({
      stampId: 6,
    }).idempotencyKey,
  );
});

test("different redemptions produce different review identifiers", () => {
  assert.notEqual(
    prepare({
      redemptionId: 20,
    }).idempotencyKey,

    prepare({
      redemptionId: 21,
    }).idempotencyKey,
  );
});

test("different review categories produce different identifiers", () => {
  assert.notEqual(
    prepare().idempotencyKey,

    prepare({
      type: "REWARD_RESTORATION_BLOCKED",
    }).idempotencyKey,
  );
});

test("different corrected amounts produce separate review identifiers", () => {
  const first = prepare({
    type: "PARTIAL_REFUND",

    fullyRefunded: false,
    correctedEligibleAmount: 50000,
  });

  const second = prepare({
    type: "PARTIAL_REFUND",

    fullyRefunded: false,
    correctedEligibleAmount: 40000,
  });

  assert.notEqual(first.idempotencyKey, second.idempotencyKey);
});

test("full and partial correction contexts produce separate identifiers", () => {
  const first = prepare({
    type: "INCONSISTENT_ACTIVITY",

    fullyRefunded: true,
    correctedEligibleAmount: 0,
  });

  const second = prepare({
    type: "INCONSISTENT_ACTIVITY",

    fullyRefunded: false,
    correctedEligibleAmount: 0,
  });

  assert.notEqual(first.idempotencyKey, second.idempotencyKey);
});

test("unknown membership uses a deterministic identifier placeholder", () => {
  const result = prepare({
    type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

    memberId: null,

    rewardId: null,
    stampId: null,
    redemptionId: null,
  });

  assert.equal(
    result.idempotencyKey,
    "loyalty-review:AMBIGUOUS_CUSTOMER_ATTRIBUTION:unknown:500:none:none:none:0:full",
  );
});

test("maximum supported identifiers remain within the database key limit", () => {
  const maximum = 2_147_483_647;

  const result = prepare({
    type: "REDEEMED_REWARD_INVALIDATED",

    memberId: maximum,
    saleId: maximum,

    rewardId: maximum,
    stampId: maximum,
    redemptionId: maximum,

    fullyRefunded: false,
    correctedEligibleAmount: maximum,
  });

  assert.ok(result.idempotencyKey.length <= 255);
});

// Immutability and operation boundaries.

test("does not mutate the supplied review case input", () => {
  const input = createInput();

  const before = structuredClone(input);

  prepareLoyaltyReviewCase(input);

  assert.deepEqual(input, before);
});

test("repeated preparation produces identical review case records", () => {
  const input = createInput();

  assert.deepEqual(
    prepareLoyaltyReviewCase(input),
    prepareLoyaltyReviewCase(input),
  );
});

test("does not automatically resolve newly prepared review cases", () => {
  const result = prepare();

  assert.equal(result.status, "PENDING");

  assert.equal("resolvedAt" in result, false);
  assert.equal("resolvedByUserId" in result, false);
  assert.equal("resolutionNote" in result, false);
});
