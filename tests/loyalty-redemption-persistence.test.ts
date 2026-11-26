import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyReward,
  LoyaltyRedemption,
} from "../src/generated/prisma/client";

import {
  validatePreparedLoyaltyRedemption,
  isSameLoyaltyRedemption,
  persistLoyaltyRedemption,
  type LoyaltyRedemptionWriteInput,
} from "../src/lib/loyalty/redemption-persistence";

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
    minimumPurchase: 60000,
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

function prepared(
  reward: LoyaltyReward = milestone(),
  subtotal = 100000,
): LoyaltyRedemptionWriteInput {
  const calculation = calculateLoyaltyDiscount(subtotal, reward);

  if (!calculation.success) {
    throw new Error(calculation.reason);
  }

  return {
    saleId: 500,
    recordedByUserId: 1,
    redeemedAt: now,

    preview: {
      ...calculation.data,

      memberId: reward.memberId,
      customerId: 10,
      rewardId: reward.id,
      rewardType: reward.type,

      rewardExpiresAt: reward.expiresAt,
      redemptionDate: getLoyaltyLocalDate(now),

      programVersion: 1,
      rewardProgramVersion: reward.programVersion,
    },
  };
}

function redemption(
  input: LoyaltyRedemptionWriteInput = prepared(),
  changes: Partial<LoyaltyRedemption> = {},
): LoyaltyRedemption {
  const { preview } = input;

  return {
    id: 1,

    memberId: preview.memberId,
    rewardId: preview.rewardId,
    saleId: input.saleId,

    status: "COMPLETED",

    redemptionDate: preview.redemptionDate,

    eligibleSubtotal: preview.eligibleSubtotal,
    discountPercent: preview.discountPercent,
    maximumDiscount: preview.maximumDiscount,
    minimumPurchase: preview.minimumPurchase,
    discountAmount: preview.discountAmount,
    finalEligibleAmount: preview.finalEligibleAmount,

    protectedCommissionBaseAmount: preview.protectedCommissionBaseAmount,

    programVersion: preview.programVersion,

    rewardExpiresAt: preview.rewardExpiresAt,

    recordedByUserId: input.recordedByUserId,
    redeemedAt: input.redeemedAt,

    reversedAt: null,
    reversalReason: null,
    reviewReason: null,

    idempotencyKey: `loyalty-redemption:checkout:${input.saleId}`,

    createdAt: now,
    updatedAt: now,

    ...changes,
  };
}

type MockOptions = {
  rewards?: LoyaltyReward[];
  redemptions?: LoyaltyRedemption[];
  failRead?: boolean;
  failWrite?: boolean;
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

  const rewards = structuredClone(options.rewards ?? [milestone()]);

  const redemptions = structuredClone(options.redemptions ?? []);

  function recordRead(name: string) {
    calls.push(name);

    if (options.failRead) {
      throw new Error("Simulated redemption read failure");
    }
  }

  const tx = {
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
    },

    loyaltyRedemption: {
      findUnique: async (args: {
        where: {
          saleId: number;
        };
      }) => {
        recordRead("FIND_SALE_REDEMPTION");

        return structuredClone(
          redemptions.find((record) => record.saleId === args.where.saleId) ??
            null,
        );
      },

      findMany: async (args: { where: RedemptionFilter; take?: number }) => {
        recordRead("FIND_REDEMPTIONS");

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

      create: async (args: {
        data: Omit<
          LoyaltyRedemption,
          | "id"
          | "reversedAt"
          | "reversalReason"
          | "reviewReason"
          | "createdAt"
          | "updatedAt"
        >;
      }) => {
        calls.push("CREATE_REDEMPTION");

        if (options.failWrite) {
          throw new Error("Simulated redemption write failure");
        }

        const record: LoyaltyRedemption = {
          ...args.data,

          id: Math.max(0, ...redemptions.map((item) => item.id)) + 1,

          reversedAt: null,
          reversalReason: null,
          reviewReason: null,

          createdAt: now,
          updatedAt: now,
        };

        redemptions.push(record);

        return structuredClone(record);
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

// Financial snapshot validation.

test("accepts a valid milestone redemption snapshot", () => {
  const reward = milestone();

  assert.doesNotThrow(() =>
    validatePreparedLoyaltyRedemption(prepared(reward), reward),
  );
});

test("accepts a valid welcome redemption snapshot", () => {
  const reward = welcome();

  assert.doesNotThrow(() =>
    validatePreparedLoyaltyRedemption(prepared(reward), reward),
  );
});

test("rejects altered redemption discount amounts", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.preview.discountAmount = 30000;

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects altered final eligible amounts", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.preview.finalEligibleAmount = 70000;

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects commission protection on welcome redemptions", () => {
  const reward = welcome();
  const input = prepared(reward);

  input.preview.protectedCommissionBaseAmount = 10000;

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects missing milestone commission protection", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.preview.protectedCommissionBaseAmount = 0;

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects altered immutable reward financial terms", () => {
  const reward = milestone();

  for (const changes of [
    { discountPercent: 25 },
    { maximumDiscount: 50000 },
    { minimumPurchase: 50000 },
  ]) {
    const input = prepared(reward);

    Object.assign(input.preview, changes);

    assert.throws(
      () => validatePreparedLoyaltyRedemption(input, reward),
      /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
    );
  }
});

test("rejects invalid stored reward commission policies", () => {
  for (const reward of [
    milestone({
      protectTechnicianCommissions: false,
    }),
    welcome({
      protectTechnicianCommissions: true,
    }),
  ]) {
    assert.throws(
      () => validatePreparedLoyaltyRedemption(prepared(reward), reward),
      /LOYALTY_INVALID_REWARD_COMMISSION_POLICY/,
    );
  }
});

test("rejects invalid eligible purchase amounts", () => {
  const reward = milestone();

  for (const amount of [59999, -100000, 100000.5, Infinity, NaN]) {
    const input = prepared(reward);

    input.preview.eligibleSubtotal = amount;

    assert.throws(
      () => validatePreparedLoyaltyRedemption(input, reward),
      /LOYALTY_INVALID_REDEMPTION_FINANCIALS/,
    );
  }
});

// Identity and timestamp validation.

test("rejects invalid sale identifiers", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.saleId = 0;

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_INVALID_SALE_ID/,
  );
});

test("rejects invalid redemption staff identifiers", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.recordedByUserId = -1;

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_INVALID_REDEMPTION_ACTOR_ID/,
  );
});

test("rejects invalid redemption identity fields", () => {
  const reward = milestone();

  for (const changes of [
    { memberId: 0 },
    { customerId: -1 },
    { rewardId: 1.5 },
  ]) {
    const input = prepared(reward);

    Object.assign(input.preview, changes);

    assert.throws(
      () => validatePreparedLoyaltyRedemption(input, reward),
      /LOYALTY_INVALID_REDEMPTION_IDENTITY/,
    );
  }
});

test("rejects mismatched reward ownership", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.preview.memberId = 2;

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_REDEMPTION_REWARD_MISMATCH/,
  );
});

test("rejects mismatched reward identifiers", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.preview.rewardId = 999;

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_REDEMPTION_REWARD_MISMATCH/,
  );
});

test("rejects mismatched reward types", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.preview.rewardType = "WELCOME";

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_REDEMPTION_REWARD_MISMATCH/,
  );
});

test("rejects mismatched reward program versions", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.preview.rewardProgramVersion = 2;

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_REDEMPTION_PROGRAM_VERSION_MISMATCH/,
  );
});

test("accepts redemption under a newer program configuration", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.preview.programVersion = 2;

  assert.doesNotThrow(() => validatePreparedLoyaltyRedemption(input, reward));
});

test("rejects invalid redemption timestamps", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.redeemedAt = new Date("invalid");

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_INVALID_REDEMPTION_TIMESTAMPS/,
  );
});

test("rejects redemption before reward issuance", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.redeemedAt = new Date(reward.issuedAt.getTime() - 1);

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_INVALID_REDEMPTION_TIMESTAMPS/,
  );
});

test("rejects redemption at the expiration deadline", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.redeemedAt = reward.expiresAt;

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_INVALID_REDEMPTION_TIMESTAMPS/,
  );
});

test("rejects mismatched Colombia-local redemption dates", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.preview.redemptionDate = "2026-11-24";

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_REDEMPTION_DATE_MISMATCH/,
  );
});

test("rejects altered original reward expiration", () => {
  const reward = milestone();
  const input = prepared(reward);

  input.preview.rewardExpiresAt = new Date("2027-02-01T15:00:00.000Z");

  assert.throws(
    () => validatePreparedLoyaltyRedemption(input, reward),
    /LOYALTY_REDEMPTION_EXPIRATION_MISMATCH/,
  );
});

// Successful persistence.

test("persists an immutable milestone redemption", async () => {
  const db = createMockTransaction();

  const result = await persistLoyaltyRedemption(db.tx, prepared());

  assert.equal(result.duplicate, false);
  assert.equal(result.record.status, "COMPLETED");
  assert.equal(result.record.discountAmount, 20000);
  assert.equal(result.record.finalEligibleAmount, 80000);

  assert.equal(result.record.protectedCommissionBaseAmount, 20000);

  assert.equal(db.redemptions.length, 1);
});

test("persists welcome redemptions without commission protection", async () => {
  const reward = welcome();

  const db = createMockTransaction({
    rewards: [reward],
  });

  const result = await persistLoyaltyRedemption(db.tx, prepared(reward));

  assert.equal(result.record.discountAmount, 10000);
  assert.equal(result.record.finalEligibleAmount, 90000);

  assert.equal(result.record.protectedCommissionBaseAmount, 0);
});

test("preserves the staff identity and original expiration", async () => {
  const reward = milestone();
  const input = prepared(reward);

  input.recordedByUserId = 7;

  const db = createMockTransaction();

  const result = await persistLoyaltyRedemption(db.tx, input);

  assert.equal(result.record.recordedByUserId, 7);

  assert.deepEqual(result.record.rewardExpiresAt, reward.expiresAt);

  assert.deepEqual(result.record.redeemedAt, now);
});

test("generates a deterministic redemption persistence key", async () => {
  const db = createMockTransaction();

  const result = await persistLoyaltyRedemption(db.tx, prepared());

  assert.equal(result.record.idempotencyKey, "loyalty-redemption:checkout:500");
});

test("preserves milestone and welcome discount caps", async () => {
  for (const [reward, expected] of [
    [milestone(), 40000],
    [welcome(), 20000],
  ] as const) {
    const db = createMockTransaction({
      rewards: [reward],
    });

    const result = await persistLoyaltyRedemption(
      db.tx,
      prepared(reward, 300000),
    );

    assert.equal(result.record.discountAmount, expected);
  }
});

// Idempotency and duplicate protection.

test("recognizes identical immutable redemption snapshots", () => {
  const reward = milestone();
  const input = prepared(reward);

  assert.equal(isSameLoyaltyRedemption(redemption(input), input, reward), true);
});

test("repeated persistence does not duplicate a redemption", async () => {
  const db = createMockTransaction();

  const input = prepared();

  const first = await persistLoyaltyRedemption(db.tx, input);

  const second = await persistLoyaltyRedemption(db.tx, input);

  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);

  assert.deepEqual(first.record, second.record);
  assert.equal(db.redemptions.length, 1);
});

test("returns the original redemption after the reward is consumed", async () => {
  const reward = milestone({
    status: "REDEEMED",
    redeemedAt: now,
  });

  const input = prepared(reward);

  const db = createMockTransaction({
    rewards: [reward],
    redemptions: [redemption(input)],
  });

  const result = await persistLoyaltyRedemption(db.tx, input);

  assert.equal(result.duplicate, true);
  assert.equal(db.redemptions.length, 1);
});

test("preserves reversed redemption status on identical retries", async () => {
  const input = prepared();

  const db = createMockTransaction({
    redemptions: [
      redemption(input, {
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],
  });

  const result = await persistLoyaltyRedemption(db.tx, input);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.status, "REVERSED");
  assert.equal(db.redemptions.length, 1);
});

test("preserves review-required redemption status on identical retries", async () => {
  const input = prepared();

  const db = createMockTransaction({
    redemptions: [
      redemption(input, {
        status: "REQUIRES_REVIEW",
        reviewReason: "Pending correction",
      }),
    ],
  });

  const result = await persistLoyaltyRedemption(db.tx, input);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.status, "REQUIRES_REVIEW");
});

test("rejects conflicting financial retries", async () => {
  const db = createMockTransaction();

  await persistLoyaltyRedemption(db.tx, prepared());

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, prepared(milestone(), 120000)),
    /LOYALTY_REDEMPTION_IDEMPOTENCY_CONFLICT/,
  );

  assert.equal(db.redemptions.length, 1);
});

test("rejects conflicting staff identities on retries", async () => {
  const db = createMockTransaction();

  await persistLoyaltyRedemption(db.tx, prepared());

  const input = prepared();

  input.recordedByUserId = 2;

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, input),
    /LOYALTY_REDEMPTION_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting original redemption timestamps", async () => {
  const db = createMockTransaction();

  await persistLoyaltyRedemption(db.tx, prepared());

  const input = prepared();

  input.redeemedAt = new Date(now.getTime() + 1000);

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, input),
    /LOYALTY_REDEMPTION_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting program versions on retries", async () => {
  const db = createMockTransaction();

  await persistLoyaltyRedemption(db.tx, prepared());

  const input = prepared();

  input.preview.programVersion = 2;

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, input),
    /LOYALTY_REDEMPTION_IDEMPOTENCY_CONFLICT/,
  );
});

// Daily limits and reward availability.

test("rejects another redemption on the same day", async () => {
  const input = prepared();

  const db = createMockTransaction({
    redemptions: [
      redemption(input, {
        saleId: 499,
        rewardId: 999,
      }),
    ],
  });

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, input),
    /LOYALTY_DAILY_REDEMPTION_LIMIT_REACHED/,
  );
});

test("review-required redemptions occupy the daily allowance", async () => {
  const input = prepared();

  const db = createMockTransaction({
    redemptions: [
      redemption(input, {
        saleId: 499,
        rewardId: 999,
        status: "REQUIRES_REVIEW",
      }),
    ],
  });

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, input),
    /LOYALTY_DAILY_REDEMPTION_LIMIT_REACHED/,
  );
});

test("allows restored rewards without effective redemptions", async () => {
  const input = prepared();

  const db = createMockTransaction({
    redemptions: [
      redemption(input, {
        saleId: 499,
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],
  });

  const result = await persistLoyaltyRedemption(db.tx, input);

  assert.equal(result.duplicate, false);
  assert.equal(db.redemptions.length, 2);
});

test("rejects a reward with an effective previous redemption", async () => {
  const input = prepared();

  const db = createMockTransaction({
    redemptions: [
      redemption(input, {
        saleId: 499,
        redemptionDate: "2026-11-24",
      }),
    ],
  });

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, input),
    /LOYALTY_REWARD_ALREADY_REDEEMED/,
  );
});

test("rejects unavailable reward lifecycle statuses", async () => {
  for (const status of ["REDEEMED", "EXPIRED", "REVOKED"] as const) {
    const reward = milestone({ status });

    const db = createMockTransaction({
      rewards: [reward],
    });

    await assert.rejects(
      () => persistLoyaltyRedemption(db.tx, prepared(reward)),
      /LOYALTY_REWARD_NOT_AVAILABLE/,
    );

    assert.equal(db.redemptions.length, 0);
  }
});

test("rejects inconsistent available reward lifecycle timestamps", async () => {
  for (const changes of [
    { redeemedAt: now },
    { expiredAt: now },
    { revokedAt: now },
  ]) {
    const reward = milestone(changes);

    const db = createMockTransaction({
      rewards: [reward],
    });

    await assert.rejects(
      () => persistLoyaltyRedemption(db.tx, prepared(reward)),
      /LOYALTY_REWARD_NOT_AVAILABLE/,
    );
  }
});

test("rejects missing or differently owned rewards", async () => {
  for (const rewards of [[], [milestone({ memberId: 2 })]]) {
    const db = createMockTransaction({
      rewards,
    });

    await assert.rejects(
      () => persistLoyaltyRedemption(db.tx, prepared()),
      /LOYALTY_REDEMPTION_REWARD_NOT_FOUND/,
    );
  }
});

// Failure propagation and repository responsibilities.

test("propagates database redemption read failures", async () => {
  const db = createMockTransaction({
    failRead: true,
  });

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, prepared()),
    /Simulated redemption read failure/,
  );
});

test("propagates database redemption write failures", async () => {
  const db = createMockTransaction({
    failWrite: true,
  });

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, prepared()),
    /Simulated redemption write failure/,
  );

  assert.equal(db.redemptions.length, 0);
});

test("rejects invalid staff identity before querying", async () => {
  const db = createMockTransaction();

  const input = prepared();

  input.recordedByUserId = 0;

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, input),
    /LOYALTY_INVALID_REDEMPTION_ACTOR_ID/,
  );

  assert.equal(db.calls.length, 0);
});

test("does not persist invalid financial snapshots", async () => {
  const db = createMockTransaction();

  const input = prepared();

  input.preview.discountAmount = 99999;

  await assert.rejects(
    () => persistLoyaltyRedemption(db.tx, input),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );

  assert.ok(!db.calls.includes("CREATE_REDEMPTION"));

  assert.equal(db.redemptions.length, 0);
});

test("does not independently modify reward lifecycle status", async () => {
  const db = createMockTransaction();

  await persistLoyaltyRedemption(db.tx, prepared());

  assert.equal(db.rewards[0].status, "AVAILABLE");
  assert.equal(db.rewards[0].redeemedAt, null);
});

test("does not mutate the supplied redemption input", async () => {
  const db = createMockTransaction();

  const input = prepared();
  const before = structuredClone(input);

  await persistLoyaltyRedemption(db.tx, input);

  assert.deepEqual(input, before);
});
