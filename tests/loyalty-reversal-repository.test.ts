import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyStamp,
  LoyaltyReward,
  LoyaltyRedemption,
  LoyaltyQualifyingVisit,
} from "../src/generated/prisma/client";

import {
  loadLoyaltyReversalState,
  type LoyaltyReversalLookupInput,
} from "../src/lib/loyalty/reversal-repository";

const now = new Date("2026-11-25T15:00:00.000Z");
const earnedAt = new Date("2026-11-20T15:00:00.000Z");

function createVisit(
  changes: Partial<LoyaltyQualifyingVisit> = {},
): LoyaltyQualifyingVisit {
  return {
    id: 1,
    memberId: 1,
    saleId: 500,

    status: "QUALIFIED",
    source: "CHECKOUT",

    visitDate: "2026-11-20",

    qualifyingAmount: 80000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,

    visitedAt: earnedAt,
    qualifiedAt: earnedAt,

    stampAwarded: true,

    reversedAt: null,
    reversalReason: null,

    idempotencyKey: "loyalty-visit:1:500",

    createdAt: earnedAt,
    updatedAt: earnedAt,

    ...changes,
  };
}

function createStamp(changes: Partial<LoyaltyStamp> = {}): LoyaltyStamp {
  return {
    id: 10,
    memberId: 1,
    saleId: 500,
    rewardId: null,

    status: "AVAILABLE",
    source: "CHECKOUT",

    visitDate: "2026-11-20",

    qualifyingAmount: 80000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,

    earnedAt,
    issuedAt: earnedAt,

    consumedAt: null,
    expiredAt: null,
    reversedAt: null,

    reason: null,

    idempotencyKey: "loyalty-stamp:checkout:1:500",

    createdAt: earnedAt,
    updatedAt: earnedAt,

    ...changes,
  };
}

function createReward(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
  return {
    id: 100,
    memberId: 1,

    type: "VISIT_MILESTONE",
    status: "AVAILABLE",

    discountPercent: 20,
    maximumDiscount: 40000,
    minimumPurchase: 60000,
    protectTechnicianCommissions: true,

    programVersion: 1,
    requiredStamps: 5,

    earnedAt,
    issuedAt: earnedAt,

    expiresAt: new Date("2027-01-19T15:00:00.000Z"),
    validityDays: 60,

    redeemedAt: null,
    expiredAt: null,
    revokedAt: null,

    reason: null,

    idempotencyKey: "loyalty-milestone:1:6-7-8-9-10",

    createdAt: earnedAt,
    updatedAt: earnedAt,

    ...changes,
  };
}

function createRedeemedReward(
  changes: Partial<LoyaltyReward> = {},
): LoyaltyReward {
  return createReward({
    id: 200,
    status: "REDEEMED",

    earnedAt: new Date("2026-11-10T15:00:00.000Z"),
    issuedAt: new Date("2026-11-10T15:00:00.000Z"),
    expiresAt: new Date("2027-01-09T15:00:00.000Z"),

    redeemedAt: earnedAt,

    idempotencyKey: "loyalty-milestone:1:1-2-3-4-5",

    ...changes,
  });
}

function createRedemption(
  changes: Partial<LoyaltyRedemption> = {},
): LoyaltyRedemption {
  return {
    id: 20,
    memberId: 1,
    rewardId: 200,
    saleId: 500,

    status: "COMPLETED",
    redemptionDate: "2026-11-20",

    eligibleSubtotal: 100000,
    discountPercent: 20,
    maximumDiscount: 40000,
    minimumPurchase: 60000,

    discountAmount: 20000,
    finalEligibleAmount: 80000,

    protectedCommissionBaseAmount: 20000,

    programVersion: 1,

    rewardExpiresAt: new Date("2027-01-09T15:00:00.000Z"),

    recordedByUserId: 7,
    redeemedAt: earnedAt,

    reversedAt: null,
    reversalReason: null,
    reviewReason: null,

    idempotencyKey: "loyalty-redemption:checkout:500",

    createdAt: earnedAt,
    updatedAt: earnedAt,

    ...changes,
  };
}

type MockOptions = {
  visits?: LoyaltyQualifyingVisit[];
  stamps?: LoyaltyStamp[];
  rewards?: LoyaltyReward[];
  redemptions?: LoyaltyRedemption[];

  failRead?: string;

  ignoreStampIdentity?: boolean;
  ignoreRewardIdentity?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const visits = structuredClone(options.visits ?? []);
  const stamps = structuredClone(options.stamps ?? []);
  const rewards = structuredClone(options.rewards ?? []);
  const redemptions = structuredClone(options.redemptions ?? []);

  function recordRead(name: string) {
    calls.push(name);

    if (options.failRead === name) {
      throw new Error(`Simulated read failure: ${name}`);
    }
  }

  const tx = {
    loyaltyQualifyingVisit: {
      findUnique: async (args: {
        where: {
          memberId_saleId: {
            memberId: number;
            saleId: number;
          };
        };
      }) => {
        recordRead("FIND_VISIT");

        const identity = args.where.memberId_saleId;

        return structuredClone(
          visits.find(
            (visit) =>
              visit.memberId === identity.memberId &&
              visit.saleId === identity.saleId,
          ) ?? null,
        );
      },
    },

    loyaltyStamp: {
      findUnique: async (args: {
        where: {
          memberId_saleId: {
            memberId: number;
            saleId: number;
          };
        };
      }) => {
        recordRead("FIND_STAMP");

        if (options.ignoreStampIdentity) {
          return structuredClone(stamps[0] ?? null);
        }

        const identity = args.where.memberId_saleId;

        return structuredClone(
          stamps.find(
            (stamp) =>
              stamp.memberId === identity.memberId &&
              stamp.saleId === identity.saleId,
          ) ?? null,
        );
      },
    },

    loyaltyReward: {
      findUnique: async (args: {
        where: {
          id_memberId: {
            id: number;
            memberId: number;
          };
        };
      }) => {
        recordRead("FIND_REWARD");

        if (options.ignoreRewardIdentity) {
          return structuredClone(rewards[0] ?? null);
        }

        const identity = args.where.id_memberId;

        return structuredClone(
          rewards.find(
            (reward) =>
              reward.id === identity.id &&
              reward.memberId === identity.memberId,
          ) ?? null,
        );
      },
    },

    loyaltyRedemption: {
      findUnique: async (args: {
        where: {
          saleId: number;
        };
      }) => {
        recordRead("FIND_REDEMPTION");

        return structuredClone(
          redemptions.find(
            (redemption) => redemption.saleId === args.where.saleId,
          ) ?? null,
        );
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    visits,
    stamps,
    rewards,
    redemptions,
  };
}

function lookup(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyReversalLookupInput> = {},
) {
  return loadLoyaltyReversalState(tx, {
    memberId: 1,
    saleId: 500,
    ...changes,
  });
}

// Basic reversal state loading.

test("recognizes a sale without loyalty activity", async () => {
  const db = createMockTransaction();

  const result = await lookup(db.tx);

  assert.equal(result.hasLoyaltyActivity, false);
  assert.equal(result.qualifyingVisit, null);
  assert.equal(result.stamp, null);
  assert.equal(result.stampReward, null);
  assert.equal(result.redemption, null);
  assert.equal(result.redeemedReward, null);
});

test("loads a qualifying visit and its original stamp", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
    stamps: [createStamp()],
  });

  const result = await lookup(db.tx);

  assert.equal(result.hasLoyaltyActivity, true);
  assert.equal(result.qualifyingVisit?.id, 1);
  assert.equal(result.stamp?.id, 10);
});

test("loads qualifying activity that did not award a stamp", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        stampAwarded: false,
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.hasLoyaltyActivity, true);
  assert.equal(result.qualifyingVisit?.stampAwarded, false);
  assert.equal(result.stamp, null);
});

test("loads an expired stamp without restoring it", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
    stamps: [
      createStamp({
        status: "EXPIRED",
        expiredAt: now,
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.stamp?.status, "EXPIRED");
});

test("loads previously reversed qualifying activity", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],

    stamps: [
      createStamp({
        status: "REVERSED",
        reversedAt: now,
        reason: "Full refund",
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.qualifyingVisit?.status, "REVERSED");
  assert.equal(result.stamp?.status, "REVERSED");
});

test("supports historical qualifying visits and stamps", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        source: "HISTORICAL_IMPORT",
      }),
    ],

    stamps: [
      createStamp({
        source: "HISTORICAL_IMPORT",
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.stamp?.source, "HISTORICAL_IMPORT");
  assert.equal(result.qualifyingVisit?.source, "HISTORICAL_IMPORT");
});

test("supports manual stamps without automatic visit history", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp({
        source: "MANUAL_ADJUSTMENT",
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.hasLoyaltyActivity, true);
  assert.equal(result.stamp?.source, "MANUAL_ADJUSTMENT");
  assert.equal(result.qualifyingVisit, null);
});

// Qualifying activity integrity.

test("rejects qualifying visits missing their original stamp", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_MISSING_STAMP_HISTORY/,
  );
});

test("rejects checkout stamps missing qualifying visit history", async () => {
  const db = createMockTransaction({
    stamps: [createStamp()],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_MISSING_QUALIFYING_VISIT/,
  );
});

test("rejects historical stamps missing qualifying visit history", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp({
        source: "HISTORICAL_IMPORT",
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_MISSING_QUALIFYING_VISIT/,
  );
});

test("rejects unexpected stamps on visits that did not award one", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        stampAwarded: false,
      }),
    ],
    stamps: [createStamp()],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_QUALIFICATION_MISMATCH/,
  );
});

test("rejects inconsistent financial qualification snapshots", async () => {
  for (const changes of [
    { qualifyingAmount: 90000 },
    { minimumQualifyingPurchase: 70000 },
    { programVersion: 2 },
  ]) {
    const db = createMockTransaction({
      visits: [createVisit()],
      stamps: [createStamp(changes)],
    });

    await assert.rejects(
      () => lookup(db.tx),
      /LOYALTY_REVERSAL_QUALIFICATION_MISMATCH/,
    );
  }
});

test("rejects inconsistent original visit timestamps", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        earnedAt: new Date(earnedAt.getTime() + 1000),
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_QUALIFICATION_MISMATCH/,
  );
});

test("rejects inconsistent original visit dates", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        visitDate: "2026-11-21",
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_QUALIFICATION_MISMATCH/,
  );
});

test("rejects inconsistent qualification sources", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        source: "HISTORICAL_IMPORT",
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_QUALIFICATION_MISMATCH/,
  );
});

test("rejects a reversed stamp with an active qualifying visit", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        status: "REVERSED",
        reversedAt: now,
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_INCONSISTENT_ACTIVITY/,
  );
});

test("rejects a reversed qualifying visit with an active stamp", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        status: "REVERSED",
        reversedAt: now,
      }),
    ],

    stamps: [createStamp()],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_INCONSISTENT_ACTIVITY/,
  );
});

test("rejects invalid qualifying visit idempotency keys", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        idempotencyKey: "incorrect-key",
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_INCONSISTENT_QUALIFYING_VISIT/,
  );
});

// Earned reward relationships.

test("loads the reward generated by a consumed stamp", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        status: "CONSUMED",
        rewardId: 100,
        consumedAt: earnedAt,
      }),
    ],

    rewards: [createReward()],
  });

  const result = await lookup(db.tx);

  assert.equal(result.stampReward?.id, 100);
  assert.equal(result.stampReward?.status, "AVAILABLE");
  assert.equal(result.redeemedReward, null);
});

test("loads earned rewards regardless of lifecycle status", async () => {
  for (const status of [
    "AVAILABLE",
    "REDEEMED",
    "EXPIRED",
    "REVOKED",
  ] as const) {
    const db = createMockTransaction({
      visits: [createVisit()],

      stamps: [
        createStamp({
          status: "CONSUMED",
          rewardId: 100,
          consumedAt: earnedAt,
        }),
      ],

      rewards: [createReward({ status })],
    });

    const result = await lookup(db.tx);

    assert.equal(result.stampReward?.status, status);
  }
});

test("rejects consumed stamps without a reward link", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        status: "CONSUMED",
        consumedAt: earnedAt,
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_MISSING_EARNED_REWARD/,
  );
});

test("rejects missing earned rewards", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        status: "CONSUMED",
        rewardId: 100,
        consumedAt: earnedAt,
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_EARNED_REWARD_NOT_FOUND/,
  );
});

test("rejects earned rewards belonging to another member", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        status: "CONSUMED",
        rewardId: 100,
        consumedAt: earnedAt,
      }),
    ],

    rewards: [
      createReward({
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_EARNED_REWARD_NOT_FOUND/,
  );
});

test("rejects welcome rewards incorrectly linked to stamps", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        status: "CONSUMED",
        rewardId: 100,
        consumedAt: earnedAt,
      }),
    ],

    rewards: [
      createReward({
        type: "WELCOME",
        requiredStamps: 0,
        protectTechnicianCommissions: false,
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_INVALID_EARNED_REWARD_TYPE/,
  );
});

test("rejects inconsistent earned reward identities", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        status: "CONSUMED",
        rewardId: 100,
        consumedAt: earnedAt,
      }),
    ],

    rewards: [
      createReward({
        id: 999,
      }),
    ],

    ignoreRewardIdentity: true,
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_EARNED_REWARD_MISMATCH/,
  );
});

// Redeemed reward relationships.

test("loads a redemption without qualifying stamp activity", async () => {
  const db = createMockTransaction({
    rewards: [createRedeemedReward()],
    redemptions: [createRedemption()],
  });

  const result = await lookup(db.tx);

  assert.equal(result.hasLoyaltyActivity, true);
  assert.equal(result.redemption?.id, 20);
  assert.equal(result.redeemedReward?.id, 200);
  assert.equal(result.stamp, null);
});

test("loads earned and redeemed rewards independently", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        status: "CONSUMED",
        rewardId: 100,
        consumedAt: earnedAt,
      }),
    ],

    rewards: [createReward(), createRedeemedReward()],

    redemptions: [createRedemption()],
  });

  const result = await lookup(db.tx);

  assert.equal(result.stampReward?.id, 100);
  assert.equal(result.redeemedReward?.id, 200);
  assert.equal(result.redemption?.rewardId, 200);
});

test("preserves previously reversed redemption history", async () => {
  const db = createMockTransaction({
    rewards: [
      createRedeemedReward({
        status: "AVAILABLE",
        redeemedAt: null,
      }),
    ],

    redemptions: [
      createRedemption({
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.redemption?.status, "REVERSED");
  assert.equal(result.redeemedReward?.status, "AVAILABLE");
});

test("loads redemptions requiring OWNER review", async () => {
  const db = createMockTransaction({
    rewards: [createRedeemedReward()],

    redemptions: [
      createRedemption({
        status: "REQUIRES_REVIEW",
        reviewReason: "Partial refund",
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.redemption?.status, "REQUIRES_REVIEW");
});

test("preserves the shared welcome discount snapshot", async () => {
  const db = createMockTransaction({
    rewards: [
      createRedeemedReward({
        type: "WELCOME",
        requiredStamps: 0,
        discountPercent: 10,
        maximumDiscount: 20000,
        protectTechnicianCommissions: false,
      }),
    ],

    redemptions: [
      createRedemption({
        discountPercent: 10,
        maximumDiscount: 20000,
        discountAmount: 10000,
        finalEligibleAmount: 90000,
        protectedCommissionBaseAmount: 0,
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.redeemedReward?.type, "WELCOME");

  assert.equal(result.redeemedReward?.protectTechnicianCommissions, false);

  assert.equal(result.redemption?.protectedCommissionBaseAmount, 0);
});

test("preserves fully protected milestone discount snapshots", async () => {
  const db = createMockTransaction({
    rewards: [createRedeemedReward()],
    redemptions: [createRedemption()],
  });

  const result = await lookup(db.tx);

  assert.equal(result.redeemedReward?.protectTechnicianCommissions, true);

  assert.equal(result.redemption?.protectedCommissionBaseAmount, 20000);
});

test("ignores another member's redemption in a shared sale", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
    stamps: [createStamp()],

    redemptions: [
      createRedemption({
        memberId: 2,
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.hasLoyaltyActivity, true);
  assert.equal(result.stamp?.memberId, 1);
  assert.equal(result.redemption, null);
  assert.equal(result.redeemedReward, null);

  assert.ok(!db.calls.includes("FIND_REWARD"));
});

test("rejects missing redeemed reward records", async () => {
  const db = createMockTransaction({
    redemptions: [createRedemption()],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_REDEEMED_REWARD_NOT_FOUND/,
  );
});

test("rejects inconsistent redeemed reward identities", async () => {
  const db = createMockTransaction({
    rewards: [
      createRedeemedReward({
        id: 999,
      }),
    ],

    redemptions: [createRedemption()],

    ignoreRewardIdentity: true,
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_REDEEMED_REWARD_MISMATCH/,
  );
});

// Identity validation.

test("rejects invalid membership identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const memberId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(
      () => lookup(db.tx, { memberId }),
      /LOYALTY_INVALID_MEMBER_ID/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid sale identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const saleId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(
      () => lookup(db.tx, { saleId }),
      /LOYALTY_INVALID_SALE_ID/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects mismatched stamp ownership", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp({
        memberId: 2,
      }),
    ],

    ignoreStampIdentity: true,
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_STAMP_IDENTITY_MISMATCH/,
  );
});

test("rejects mismatched stamp sale identities", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp({
        saleId: 999,
      }),
    ],

    ignoreStampIdentity: true,
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REVERSAL_STAMP_IDENTITY_MISMATCH/,
  );
});

// Failure propagation and read-only behavior.

test("propagates required database read failures", async () => {
  for (const name of [
    "FIND_VISIT",
    "FIND_STAMP",
    "FIND_REWARD",
    "FIND_REDEMPTION",
  ]) {
    const db = createMockTransaction({
      visits: [createVisit()],

      stamps: [
        createStamp({
          status: "CONSUMED",
          rewardId: 100,
          consumedAt: earnedAt,
        }),
      ],

      rewards: [createReward(), createRedeemedReward()],

      redemptions: [createRedemption()],

      failRead: name,
    });

    await assert.rejects(
      () => lookup(db.tx),
      new RegExp(`Simulated read failure: ${name}`),
    );
  }
});

test("does not query reward records when no reward links exist", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
    stamps: [createStamp()],
  });

  await lookup(db.tx);

  assert.deepEqual(db.calls, ["FIND_VISIT", "FIND_STAMP", "FIND_REDEMPTION"]);
});

test("does not modify existing loyalty records", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        status: "CONSUMED",
        rewardId: 100,
        consumedAt: earnedAt,
      }),
    ],

    rewards: [createReward(), createRedeemedReward()],

    redemptions: [createRedemption()],
  });

  const before = structuredClone({
    visits: db.visits,
    stamps: db.stamps,
    rewards: db.rewards,
    redemptions: db.redemptions,
  });

  await lookup(db.tx);

  assert.deepEqual(
    {
      visits: db.visits,
      stamps: db.stamps,
      rewards: db.rewards,
      redemptions: db.redemptions,
    },
    before,
  );
});
