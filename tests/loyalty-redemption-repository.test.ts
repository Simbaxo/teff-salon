import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyRedemption,
  LoyaltyReward,
} from "../src/generated/prisma/client";

import {
  EFFECTIVE_REDEMPTION_STATUSES,
  getLoyaltyRedemptionKey,
  loadLoyaltyRedemptionState,
  loadEffectiveRewardRedemption,
  loadLoyaltyRewardForRedemption,
  loadAvailableLoyaltyRewards,
} from "../src/lib/loyalty/redemption-repository";

const now = new Date("2026-11-25T15:00:00.000Z");

const redemptionDate = "2026-11-25";

function createRedemption(
  changes: Partial<LoyaltyRedemption> = {},
): LoyaltyRedemption {
  return {
    id: 1,
    memberId: 1,
    rewardId: 100,
    saleId: 500,
    status: "COMPLETED",
    redemptionDate,

    eligibleSubtotal: 100000,
    discountPercent: 20,
    maximumDiscount: 40000,
    minimumPurchase: 60000,
    discountAmount: 20000,
    finalEligibleAmount: 80000,
    protectedCommissionBaseAmount: 20000,

    programVersion: 1,
    rewardExpiresAt: new Date("2027-01-24T15:00:00.000Z"),

    recordedByUserId: 1,
    redeemedAt: now,

    reversedAt: null,
    reversalReason: null,
    reviewReason: null,

    idempotencyKey: "loyalty-redemption:checkout:500",

    createdAt: now,
    updatedAt: now,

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

    earnedAt: new Date("2026-11-20T15:00:00.000Z"),
    issuedAt: new Date("2026-11-20T15:00:00.000Z"),
    expiresAt: new Date("2027-01-19T15:00:00.000Z"),
    validityDays: 60,

    redeemedAt: null,
    expiredAt: null,
    revokedAt: null,
    reason: null,

    idempotencyKey: "loyalty-milestone:1:1-2-3-4-5",

    createdAt: now,
    updatedAt: now,

    ...changes,
  };
}

type MockOptions = {
  redemptions?: LoyaltyRedemption[];
  rewards?: LoyaltyReward[];
  failRead?: boolean;
};

type RedemptionFilter = {
  memberId?: number;
  rewardId?: number;
  redemptionDate?: string;
  status?: {
    in: string[];
  };
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const redemptions = structuredClone(options.redemptions ?? []);

  const rewards = structuredClone(options.rewards ?? []);

  function recordCall(name: string) {
    calls.push(name);

    if (options.failRead) {
      throw new Error("Simulated database read failure");
    }
  }

  const tx = {
    loyaltyRedemption: {
      findUnique: async (args: {
        where: {
          saleId: number;
        };
      }) => {
        recordCall("FIND_SALE_REDEMPTION");

        return structuredClone(
          redemptions.find((record) => record.saleId === args.where.saleId) ??
            null,
        );
      },

      findMany: async (args: { where: RedemptionFilter; take?: number }) => {
        recordCall("FIND_REDEMPTIONS");

        const where = args.where;

        const records = redemptions
          .filter(
            (record) =>
              (where.memberId === undefined ||
                record.memberId === where.memberId) &&
              (where.rewardId === undefined ||
                record.rewardId === where.rewardId) &&
              (where.redemptionDate === undefined ||
                record.redemptionDate === where.redemptionDate) &&
              (where.status === undefined ||
                where.status.in.includes(record.status)),
          )
          .sort((a, b) => a.id - b.id);

        return structuredClone(records.slice(0, args.take ?? records.length));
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
        recordCall("FIND_REWARD");

        const identity = args.where.id_memberId;

        return structuredClone(
          rewards.find(
            (reward) =>
              reward.id === identity.id &&
              reward.memberId === identity.memberId,
          ) ?? null,
        );
      },

      findMany: async (args: {
        where: {
          memberId: number;
          status: string;
          issuedAt: { lte: Date };
          expiresAt: { gt: Date };
          redeemedAt: null;
          expiredAt: null;
          revokedAt: null;
        };
      }) => {
        recordCall("FIND_AVAILABLE_REWARDS");

        const where = args.where;

        const records = rewards
          .filter(
            (reward) =>
              reward.memberId === where.memberId &&
              reward.status === where.status &&
              reward.issuedAt <= where.issuedAt.lte &&
              reward.expiresAt > where.expiresAt.gt &&
              reward.redeemedAt === where.redeemedAt &&
              reward.expiredAt === where.expiredAt &&
              reward.revokedAt === where.revokedAt,
          )
          .sort(
            (a, b) =>
              a.earnedAt.getTime() - b.earnedAt.getTime() || a.id - b.id,
          );

        return structuredClone(records);
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    redemptions,
    rewards,
  };
}

function lookup(
  tx: Prisma.TransactionClient,
  changes: Partial<{
    memberId: number;
    saleId: number;
    redemptionDate: string;
  }> = {},
) {
  return loadLoyaltyRedemptionState(tx, {
    memberId: 1,
    saleId: 500,
    redemptionDate,
    ...changes,
  });
}

// Deterministic redemption keys.

test("generates a deterministic redemption key", () => {
  assert.equal(getLoyaltyRedemptionKey(500), "loyalty-redemption:checkout:500");
});

test("rejects invalid sale identifiers", () => {
  for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(() => getLoyaltyRedemptionKey(id), /LOYALTY_INVALID_SALE_ID/);
  }
});

test("accepts the maximum PostgreSQL integer identifier", () => {
  assert.equal(
    getLoyaltyRedemptionKey(2_147_483_647),
    "loyalty-redemption:checkout:2147483647",
  );
});

test("defines the effective redemption statuses", () => {
  assert.deepEqual(EFFECTIVE_REDEMPTION_STATUSES, [
    "COMPLETED",
    "REQUIRES_REVIEW",
  ]);
});

// Sale and daily redemption lookups.

test("allows a sale without previous redemptions", async () => {
  const db = createMockTransaction();

  const result = await lookup(db.tx);

  assert.equal(result.existingSaleRedemption, null);
  assert.equal(result.existingDailyRedemption, null);
  assert.equal(result.alreadyRedeemedSale, false);
  assert.equal(result.alreadyRedeemedRewardForDay, false);
});

test("recognizes an existing completed sale redemption", async () => {
  const db = createMockTransaction({
    redemptions: [createRedemption()],
  });

  const result = await lookup(db.tx);

  assert.equal(result.alreadyRedeemedSale, true);
  assert.equal(result.alreadyRedeemedRewardForDay, true);
  assert.equal(result.existingSaleRedemption?.id, 1);
});

test("recognizes another redemption on the same day", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        saleId: 501,
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.alreadyRedeemedSale, false);
  assert.equal(result.alreadyRedeemedRewardForDay, true);
});

test("review-required redemptions occupy the daily allowance", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        saleId: 501,
        status: "REQUIRES_REVIEW",
        reviewReason: "Pending correction",
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.alreadyRedeemedRewardForDay, true);
});

test("reversed redemptions release the daily allowance", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        saleId: 501,
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.alreadyRedeemedRewardForDay, false);
});

test("reversed redemptions still reserve their original sale", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.alreadyRedeemedSale, true);
  assert.equal(result.alreadyRedeemedRewardForDay, false);
});

test("ignores another member's daily redemption", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        memberId: 2,
        saleId: 501,
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.alreadyRedeemedRewardForDay, false);
});

test("allows redemption on a different calendar day", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        saleId: 501,
        redemptionDate: "2026-11-24",
      }),
    ],
  });

  const result = await lookup(db.tx);

  assert.equal(result.alreadyRedeemedRewardForDay, false);
});

test("rejects a sale redemption belonging to another member", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_REDEMPTION_MEMBER_MISMATCH/,
  );
});

test("rejects inconsistent duplicate daily redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption(),
      createRedemption({
        id: 2,
        saleId: 501,
        rewardId: 101,
      }),
    ],
  });

  await assert.rejects(
    () => lookup(db.tx),
    /LOYALTY_INCONSISTENT_DAILY_REDEMPTIONS/,
  );
});

test("rejects invalid member identifiers before querying", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => lookup(db.tx, { memberId: 0 }),
    /LOYALTY_INVALID_MEMBER_ID/,
  );

  assert.equal(db.calls.length, 0);
});

test("rejects invalid sale identifiers before querying", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => lookup(db.tx, { saleId: -1 }),
    /LOYALTY_INVALID_SALE_ID/,
  );

  assert.equal(db.calls.length, 0);
});

test("rejects invalid calendar dates before querying", async () => {
  const db = createMockTransaction();

  for (const date of ["2026-02-30", "25/11/2026", ""]) {
    await assert.rejects(
      () =>
        lookup(db.tx, {
          redemptionDate: date,
        }),
      /LOYALTY_INVALID_REDEMPTION_DATE/,
    );
  }

  assert.equal(db.calls.length, 0);
});

// Effective reward redemption lookups.

test("returns null for a reward without redemptions", async () => {
  const db = createMockTransaction();

  const result = await loadEffectiveRewardRedemption(db.tx, 100, 1);

  assert.equal(result, null);
});

test("loads an effective completed reward redemption", async () => {
  const db = createMockTransaction({
    redemptions: [createRedemption()],
  });

  const result = await loadEffectiveRewardRedemption(db.tx, 100, 1);

  assert.equal(result?.status, "COMPLETED");
});

test("loads review-required reward redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REQUIRES_REVIEW",
      }),
    ],
  });

  const result = await loadEffectiveRewardRedemption(db.tx, 100, 1);

  assert.equal(result?.status, "REQUIRES_REVIEW");
});

test("ignores reversed historical reward redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REVERSED",
        reversedAt: now,
      }),
    ],
  });

  const result = await loadEffectiveRewardRedemption(db.tx, 100, 1);

  assert.equal(result, null);
});

test("rejects duplicate effective reward redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption(),
      createRedemption({
        id: 2,
        saleId: 501,
        redemptionDate: "2026-11-24",
      }),
    ],
  });

  await assert.rejects(
    () => loadEffectiveRewardRedemption(db.tx, 100, 1),
    /LOYALTY_INCONSISTENT_REWARD_REDEMPTIONS/,
  );
});

test("rejects effective reward redemptions belonging to another member", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(
    () => loadEffectiveRewardRedemption(db.tx, 100, 1),
    /LOYALTY_REDEMPTION_MEMBER_MISMATCH/,
  );
});

test("rejects invalid effective reward lookup identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => loadEffectiveRewardRedemption(db.tx, 0, 1),
    /LOYALTY_INVALID_REWARD_ID/,
  );

  await assert.rejects(
    () => loadEffectiveRewardRedemption(db.tx, 100, 0),
    /LOYALTY_INVALID_MEMBER_ID/,
  );

  assert.equal(db.calls.length, 0);
});

// Individual reward loading.

test("loads a reward belonging to the requested member", async () => {
  const db = createMockTransaction({
    rewards: [createReward()],
  });

  const reward = await loadLoyaltyRewardForRedemption(db.tx, 100, 1);

  assert.equal(reward?.id, 100);
  assert.equal(reward?.memberId, 1);
});

test("does not expose another member's reward", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        memberId: 2,
      }),
    ],
  });

  const reward = await loadLoyaltyRewardForRedemption(db.tx, 100, 1);

  assert.equal(reward, null);
});

test("loads individual rewards regardless of lifecycle status", async () => {
  for (const status of [
    "AVAILABLE",
    "REDEEMED",
    "EXPIRED",
    "REVOKED",
  ] as const) {
    const db = createMockTransaction({
      rewards: [createReward({ status })],
    });

    const reward = await loadLoyaltyRewardForRedemption(db.tx, 100, 1);

    assert.equal(reward?.status, status);
  }
});

test("rejects invalid individual reward lookup identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => loadLoyaltyRewardForRedemption(db.tx, -1, 1),
    /LOYALTY_INVALID_REWARD_ID/,
  );

  await assert.rejects(
    () => loadLoyaltyRewardForRedemption(db.tx, 100, 0),
    /LOYALTY_INVALID_MEMBER_ID/,
  );

  assert.equal(db.calls.length, 0);
});

// Available reward candidates.

test("returns an empty collection without available rewards", async () => {
  const db = createMockTransaction();

  const result = await loadAvailableLoyaltyRewards(db.tx, 1, now);

  assert.deepEqual(result, []);
});

test("loads available rewards in oldest-first order", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        id: 102,
        earnedAt: new Date("2026-11-21T15:00:00.000Z"),
        issuedAt: new Date("2026-11-21T15:00:00.000Z"),
      }),
      createReward({
        id: 101,
      }),
      createReward({
        id: 100,
      }),
    ],
  });

  const result = await loadAvailableLoyaltyRewards(db.tx, 1, now);

  assert.deepEqual(
    result.map((reward) => reward.id),
    [100, 101, 102],
  );
});

test("excludes unavailable reward statuses", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward(),
      createReward({
        id: 101,
        status: "REDEEMED",
      }),
      createReward({
        id: 102,
        status: "EXPIRED",
      }),
      createReward({
        id: 103,
        status: "REVOKED",
      }),
    ],
  });

  const result = await loadAvailableLoyaltyRewards(db.tx, 1, now);

  assert.deepEqual(
    result.map((reward) => reward.id),
    [100],
  );
});

test("excludes expired rewards at the exact expiration boundary", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        expiresAt: now,
      }),
    ],
  });

  const result = await loadAvailableLoyaltyRewards(db.tx, 1, now);

  assert.equal(result.length, 0);
});

test("includes rewards immediately before expiration", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        expiresAt: new Date(now.getTime() + 1),
      }),
    ],
  });

  const result = await loadAvailableLoyaltyRewards(db.tx, 1, now);

  assert.equal(result.length, 1);
});

test("excludes rewards issued in the future", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        issuedAt: new Date(now.getTime() + 1),
      }),
    ],
  });

  const result = await loadAvailableLoyaltyRewards(db.tx, 1, now);

  assert.equal(result.length, 0);
});

test("excludes inconsistent available reward lifecycle timestamps", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        id: 101,
        redeemedAt: now,
      }),
      createReward({
        id: 102,
        expiredAt: now,
      }),
      createReward({
        id: 103,
        revokedAt: now,
      }),
    ],
  });

  const result = await loadAvailableLoyaltyRewards(db.tx, 1, now);

  assert.equal(result.length, 0);
});

test("excludes available rewards belonging to other members", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        memberId: 2,
      }),
    ],
  });

  const result = await loadAvailableLoyaltyRewards(db.tx, 1, now);

  assert.equal(result.length, 0);
});

test("preserves the shared welcome commission policy", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        type: "WELCOME",
        discountPercent: 10,
        maximumDiscount: 20000,
        requiredStamps: 0,
        protectTechnicianCommissions: false,
        validityDays: 30,
        expiresAt: new Date("2026-12-20T15:00:00.000Z"),
      }),
    ],
  });

  const result = await loadAvailableLoyaltyRewards(db.tx, 1, now);

  assert.equal(result[0]?.type, "WELCOME");
  assert.equal(result[0]?.protectTechnicianCommissions, false);
});

test("preserves full milestone commission protection", async () => {
  const db = createMockTransaction({
    rewards: [createReward()],
  });

  const result = await loadAvailableLoyaltyRewards(db.tx, 1, now);

  assert.equal(result[0]?.protectTechnicianCommissions, true);
});

test("rejects invalid available reward member identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => loadAvailableLoyaltyRewards(db.tx, 0, now),
    /LOYALTY_INVALID_MEMBER_ID/,
  );

  assert.equal(db.calls.length, 0);
});

test("rejects invalid reward lookup timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => loadAvailableLoyaltyRewards(db.tx, 1, new Date("invalid")),
    /LOYALTY_INVALID_REDEMPTION_TIMESTAMP/,
  );

  assert.equal(db.calls.length, 0);
});

// Failure propagation and immutability.

test("propagates redemption database read failures", async () => {
  const db = createMockTransaction({
    failRead: true,
  });

  await assert.rejects(() => lookup(db.tx), /Simulated database read failure/);
});

test("propagates effective redemption read failures", async () => {
  const db = createMockTransaction({
    failRead: true,
  });

  await assert.rejects(
    () => loadEffectiveRewardRedemption(db.tx, 100, 1),
    /Simulated database read failure/,
  );
});

test("propagates individual reward read failures", async () => {
  const db = createMockTransaction({
    failRead: true,
  });

  await assert.rejects(
    () => loadLoyaltyRewardForRedemption(db.tx, 100, 1),
    /Simulated database read failure/,
  );
});

test("propagates available reward read failures", async () => {
  const db = createMockTransaction({
    failRead: true,
  });

  await assert.rejects(
    () => loadAvailableLoyaltyRewards(db.tx, 1, now),
    /Simulated database read failure/,
  );
});

test("does not mutate the supplied reward and redemption records", async () => {
  const redemptions = [createRedemption()];
  const rewards = [createReward()];

  const before = structuredClone({
    redemptions,
    rewards,
  });

  const db = createMockTransaction({
    redemptions,
    rewards,
  });

  await lookup(db.tx);

  await loadAvailableLoyaltyRewards(db.tx, 1, now);

  await loadEffectiveRewardRedemption(db.tx, 100, 1);

  assert.deepEqual({ redemptions, rewards }, before);
});
