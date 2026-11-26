import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyReward,
  LoyaltyRedemption,
} from "../src/generated/prisma/client";

import {
  consumeLoyaltyReward,
  type LoyaltyRewardConsumptionInput,
} from "../src/lib/loyalty/reward-consumption";

import { calculateLoyaltyDiscount } from "../src/lib/loyalty/discounts";

import { getLoyaltyLocalDate } from "../src/lib/loyalty/dates";

const now = new Date("2026-11-25T15:00:00.000Z");

function milestone(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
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

    earnedAt: new Date("2026-11-10T15:00:00.000Z"),
    issuedAt: new Date("2026-11-10T15:00:00.000Z"),
    expiresAt: new Date("2027-01-09T15:00:00.000Z"),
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

function welcome(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
  return milestone({
    id: 101,
    type: "WELCOME",

    discountPercent: 10,
    maximumDiscount: 20000,
    protectTechnicianCommissions: false,

    requiredStamps: 0,

    earnedAt: new Date("2026-11-01T15:00:00.000Z"),
    issuedAt: new Date("2026-11-01T15:00:00.000Z"),
    expiresAt: new Date("2026-12-01T15:00:00.000Z"),
    validityDays: 30,

    idempotencyKey: "loyalty-welcome:1",

    ...changes,
  });
}

function redemption(
  reward: LoyaltyReward = milestone(),
  changes: Partial<LoyaltyRedemption> = {},
): LoyaltyRedemption {
  const calculation = calculateLoyaltyDiscount(100000, reward);

  if (!calculation.success) {
    throw new Error(calculation.reason);
  }

  return {
    id: 1,
    memberId: reward.memberId,
    rewardId: reward.id,
    saleId: 500,

    status: "COMPLETED",

    redemptionDate: getLoyaltyLocalDate(now),

    ...calculation.data,

    programVersion: 1,
    rewardExpiresAt: reward.expiresAt,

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

type MockMember = {
  id: number;
  customerId: number;
};

type MockOptions = {
  member?: MockMember | null;
  rewards?: LoyaltyReward[];
  redemptions?: LoyaltyRedemption[];
  failRead?: string;
  failUpdate?: boolean;
  updateConflict?: boolean;
  skipUpdate?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const member =
    options.member === undefined
      ? { id: 1, customerId: 10 }
      : structuredClone(options.member);

  const rewards = structuredClone(options.rewards ?? [milestone()]);

  const redemptions = structuredClone(options.redemptions ?? [redemption()]);

  function recordRead(name: string) {
    calls.push(name);

    if (options.failRead === name) {
      throw new Error(`Simulated read failure: ${name}`);
    }
  }

  const tx = {
    loyaltyMember: {
      findUnique: async (args: {
        where: {
          id: number;
        };
      }) => {
        recordRead("FIND_MEMBER");

        return member?.id === args.where.id ? structuredClone(member) : null;
      },
    },

    loyaltyRedemption: {
      findUnique: async (args: {
        where: {
          id: number;
        };
      }) => {
        recordRead("FIND_REDEMPTION");

        return structuredClone(
          redemptions.find((record) => record.id === args.where.id) ?? null,
        );
      },

      findMany: async (args: {
        where: {
          rewardId: number;
          status: {
            in: string[];
          };
        };
        take?: number;
      }) => {
        recordRead("FIND_EFFECTIVE_REDEMPTIONS");

        const records = redemptions
          .filter(
            (record) =>
              record.rewardId === args.where.rewardId &&
              args.where.status.in.includes(record.status),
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
        recordRead("FIND_REWARD");

        const identity = args.where.id_memberId;

        return structuredClone(
          rewards.find(
            (reward) =>
              reward.id === identity.id &&
              reward.memberId === identity.memberId,
          ) ?? null,
        );
      },

      updateMany: async (args: {
        where: {
          id: number;
          memberId: number;
          status: string;

          redeemedAt: null;
          expiredAt: null;
          revokedAt: null;

          issuedAt: {
            lte: Date;
          };

          expiresAt: {
            gt: Date;
          };
        };

        data: Partial<LoyaltyReward>;
      }) => {
        calls.push("UPDATE_REWARD");

        if (options.failUpdate) {
          throw new Error("Simulated reward update failure");
        }

        if (options.updateConflict) {
          return { count: 0 };
        }

        const where = args.where;

        const matching = rewards.filter(
          (reward) =>
            reward.id === where.id &&
            reward.memberId === where.memberId &&
            reward.status === where.status &&
            reward.redeemedAt === where.redeemedAt &&
            reward.expiredAt === where.expiredAt &&
            reward.revokedAt === where.revokedAt &&
            reward.issuedAt <= where.issuedAt.lte &&
            reward.expiresAt > where.expiresAt.gt,
        );

        if (!options.skipUpdate) {
          for (const reward of matching) {
            Object.assign(reward, args.data, {
              updatedAt: now,
            });
          }
        }

        return {
          count: matching.length,
        };
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    rewards,
    redemptions,
  };
}

const validInput: LoyaltyRewardConsumptionInput = {
  redemptionId: 1,
  memberId: 1,
  customerId: 10,
  rewardId: 100,
};

function consume(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyRewardConsumptionInput> = {},
) {
  return consumeLoyaltyReward(tx, {
    ...validInput,
    ...changes,
  });
}

// Successful reward consumption.

test("consumes an available milestone reward", async () => {
  const db = createMockTransaction();

  const result = await consume(db.tx);

  assert.equal(result.duplicate, false);
  assert.equal(result.reward.status, "REDEEMED");
  assert.equal(db.rewards[0].status, "REDEEMED");
  assert.equal(result.redemption.id, 1);
});

test("preserves the original redemption timestamp", async () => {
  const db = createMockTransaction();

  const result = await consume(db.tx);

  assert.deepEqual(result.reward.redeemedAt, now);

  assert.deepEqual(result.reward.redeemedAt, result.redemption.redeemedAt);
});

test("preserves full milestone commission protection", async () => {
  const db = createMockTransaction();

  const result = await consume(db.tx);

  assert.equal(result.reward.protectTechnicianCommissions, true);

  assert.equal(result.redemption.protectedCommissionBaseAmount, 20000);
});

test("consumes welcome rewards without commission protection", async () => {
  const reward = welcome();

  const db = createMockTransaction({
    rewards: [reward],
    redemptions: [redemption(reward)],
  });

  const result = await consume(db.tx, {
    rewardId: reward.id,
  });

  assert.equal(result.reward.status, "REDEEMED");

  assert.equal(result.reward.protectTechnicianCommissions, false);

  assert.equal(result.redemption.protectedCommissionBaseAmount, 0);

  assert.equal(result.redemption.discountAmount, 10000);
  assert.equal(result.redemption.finalEligibleAmount, 90000);
});

test("preserves immutable reward terms during consumption", async () => {
  const reward = milestone();

  const db = createMockTransaction({
    rewards: [reward],
  });

  const result = await consume(db.tx);

  assert.equal(result.reward.discountPercent, reward.discountPercent);

  assert.equal(result.reward.maximumDiscount, reward.maximumDiscount);

  assert.equal(result.reward.minimumPurchase, reward.minimumPurchase);

  assert.deepEqual(result.reward.expiresAt, reward.expiresAt);

  assert.equal(result.reward.programVersion, reward.programVersion);

  assert.equal(result.reward.idempotencyKey, reward.idempotencyKey);
});

test("does not consume another available reward", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone(),
      milestone({
        id: 102,
        idempotencyKey: "loyalty-milestone:1:6-7-8-9-10",
      }),
    ],
  });

  await consume(db.tx);

  assert.equal(db.rewards[0].status, "REDEEMED");
  assert.equal(db.rewards[1].status, "AVAILABLE");
  assert.equal(db.rewards[1].redeemedAt, null);
});

test("does not change the original redemption record", async () => {
  const db = createMockTransaction();

  const before = structuredClone(db.redemptions);

  await consume(db.tx);

  assert.deepEqual(db.redemptions, before);
});

// Duplicate consumption protection.

test("identical consumption retries return the existing reward", async () => {
  const db = createMockTransaction();

  const first = await consume(db.tx);
  const second = await consume(db.tx);

  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);

  assert.deepEqual(first.reward, second.reward);

  assert.equal(db.calls.filter((call) => call === "UPDATE_REWARD").length, 1);
});

test("recognizes an already redeemed reward", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone({
        status: "REDEEMED",
        redeemedAt: now,
      }),
    ],
  });

  const result = await consume(db.tx);

  assert.equal(result.duplicate, true);

  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("rejects redeemed rewards with mismatched timestamps", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone({
        status: "REDEEMED",
        redeemedAt: new Date(now.getTime() - 1000),
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_INCONSISTENT_REDEEMED_REWARD/,
  );
});

test("rejects redeemed rewards missing redemption timestamps", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone({
        status: "REDEEMED",
        redeemedAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_INCONSISTENT_REDEEMED_REWARD/,
  );
});

test("rejects inconsistent redeemed reward lifecycle fields", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone({
        status: "REDEEMED",
        redeemedAt: now,
        revokedAt: now,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_INCONSISTENT_REDEEMED_REWARD/,
  );
});

// Membership and redemption identity.

test("rejects invalid consumption identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const changes of [
    { redemptionId: 0 },
    { memberId: -1 },
    { customerId: 1.5 },
    { rewardId: 2_147_483_648 },
  ]) {
    await assert.rejects(
      () => consume(db.tx, changes),
      /LOYALTY_INVALID_REWARD_CONSUMPTION_IDENTITY/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects a missing membership", async () => {
  const db = createMockTransaction({
    member: null,
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REWARD_CONSUMPTION_MEMBER_MISMATCH/,
  );
});

test("rejects mismatched customer ownership", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        customerId: 20,
      }),
    /LOYALTY_REWARD_CONSUMPTION_MEMBER_MISMATCH/,
  );
});

test("rejects missing redemption records", async () => {
  const db = createMockTransaction({
    redemptions: [],
  });

  await assert.rejects(() => consume(db.tx), /LOYALTY_REDEMPTION_NOT_FOUND/);
});

test("rejects redemption records belonging to another member", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REWARD_CONSUMPTION_REDEMPTION_MISMATCH/,
  );
});

test("rejects mismatched redemption reward identifiers", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        rewardId: 999,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REWARD_CONSUMPTION_REDEMPTION_MISMATCH/,
  );
});

test("rejects reversed redemption records", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REDEMPTION_NOT_COMPLETED/,
  );
});

test("rejects redemptions requiring review", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        status: "REQUIRES_REVIEW",
        reviewReason: "Pending correction",
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REDEMPTION_NOT_COMPLETED/,
  );
});

test("rejects inconsistent completed redemption lifecycle fields", async () => {
  for (const changes of [
    { reversedAt: now },
    { reversalReason: "Unexpected reversal" },
    { reviewReason: "Unexpected review" },
  ]) {
    const db = createMockTransaction({
      redemptions: [redemption(milestone(), changes)],
    });

    await assert.rejects(
      () => consume(db.tx),
      /LOYALTY_REDEMPTION_NOT_COMPLETED/,
    );

    assert.ok(!db.calls.includes("UPDATE_REWARD"));
  }
});

test("rejects invalid redemption idempotency keys", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        idempotencyKey: "incorrect-key",
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_INVALID_REDEMPTION_IDEMPOTENCY_KEY/,
  );
});

test("rejects a missing reward", async () => {
  const db = createMockTransaction({
    rewards: [],
  });

  await assert.rejects(() => consume(db.tx), /LOYALTY_REWARD_NOT_FOUND/);
});

// Financial snapshot protection.

test("rejects manipulated redemption discount amounts", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        discountAmount: 30000,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects manipulated final eligible amounts", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        finalEligibleAmount: 70000,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects unprotected milestone redemption snapshots", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        protectedCommissionBaseAmount: 0,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects protected welcome redemption snapshots", async () => {
  const reward = welcome();

  const db = createMockTransaction({
    rewards: [reward],
    redemptions: [
      redemption(reward, {
        protectedCommissionBaseAmount: 10000,
      }),
    ],
  });

  await assert.rejects(
    () =>
      consume(db.tx, {
        rewardId: reward.id,
      }),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects altered original expiration timestamps", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        rewardExpiresAt: new Date("2027-02-01T15:00:00.000Z"),
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REDEMPTION_EXPIRATION_MISMATCH/,
  );
});

test("rejects redemption at the original expiration deadline", async () => {
  const reward = milestone();

  const db = createMockTransaction({
    rewards: [reward],
    redemptions: [
      redemption(reward, {
        redeemedAt: reward.expiresAt,
        redemptionDate: getLoyaltyLocalDate(reward.expiresAt),
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_INVALID_REDEMPTION_TIMESTAMPS/,
  );
});

// Reward lifecycle restrictions.

test("rejects expired and revoked rewards", async () => {
  for (const status of ["EXPIRED", "REVOKED"] as const) {
    const db = createMockTransaction({
      rewards: [milestone({ status })],
    });

    await assert.rejects(() => consume(db.tx), /LOYALTY_REWARD_NOT_AVAILABLE/);
  }
});

test("rejects inconsistent available reward lifecycle fields", async () => {
  for (const changes of [
    { redeemedAt: now },
    { expiredAt: now },
    { revokedAt: now },
  ]) {
    const db = createMockTransaction({
      rewards: [milestone(changes)],
    });

    await assert.rejects(() => consume(db.tx), /LOYALTY_REWARD_NOT_AVAILABLE/);
  }
});

test("rejects multiple effective redemptions of the same reward", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(),
      redemption(milestone(), {
        id: 2,
        saleId: 501,
        idempotencyKey: "loyalty-redemption:checkout:501",
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_INCONSISTENT_REWARD_REDEMPTIONS/,
  );
});

test("allows consumption after a previous redemption was reversed", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(),
      redemption(milestone(), {
        id: 2,
        saleId: 499,
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
        idempotencyKey: "loyalty-redemption:checkout:499",
      }),
    ],
  });

  const result = await consume(db.tx);

  assert.equal(result.duplicate, false);
  assert.equal(result.reward.status, "REDEEMED");
});

// Database failure propagation.

test("rejects unexpected conditional update conflicts", async () => {
  const db = createMockTransaction({
    updateConflict: true,
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REWARD_CONSUMPTION_CONFLICT/,
  );

  assert.equal(db.rewards[0].status, "AVAILABLE");
});

test("verifies the final reward state after updating", async () => {
  const db = createMockTransaction({
    skipUpdate: true,
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REWARD_CONSUMPTION_VERIFICATION_FAILED/,
  );
});

test("propagates reward update failures", async () => {
  const db = createMockTransaction({
    failUpdate: true,
  });

  await assert.rejects(() => consume(db.tx), /Simulated reward update failure/);
});

test("propagates all required database read failures", async () => {
  for (const name of [
    "FIND_MEMBER",
    "FIND_REDEMPTION",
    "FIND_REWARD",
    "FIND_EFFECTIVE_REDEMPTIONS",
  ]) {
    const db = createMockTransaction({
      failRead: name,
    });

    await assert.rejects(
      () => consume(db.tx),
      new RegExp(`Simulated read failure: ${name}`),
    );
  }
});

test("validates financial snapshots before updating reward status", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        discountAmount: 99999,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );

  assert.ok(!db.calls.includes("UPDATE_REWARD"));
  assert.equal(db.rewards[0].status, "AVAILABLE");
});

test("does not mutate the supplied consumption input", async () => {
  const db = createMockTransaction();

  const input = { ...validInput };
  const before = structuredClone(input);

  await consumeLoyaltyReward(db.tx, input);

  assert.deepEqual(input, before);
});
