import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma, LoyaltyReward } from "../src/generated/prisma/client";

import {
  validatePreparedLoyaltyReward,
  isSameLoyaltyRewardIssue,
  loadLifetimeWelcomeReward,
  persistLoyaltyReward,
} from "../src/lib/loyalty/reward-repository";

import type { LoyaltyRewardIssue } from "../src/lib/loyalty/reward-issuance";

const now = new Date("2026-11-25T15:00:00.000Z");

const milestone: LoyaltyRewardIssue = {
  memberId: 1,
  type: "VISIT_MILESTONE",
  status: "AVAILABLE",
  discountPercent: 20,
  maximumDiscount: 40000,
  minimumPurchase: 60000,
  protectTechnicianCommissions: true,
  programVersion: 1,
  requiredStamps: 5,
  earnedAt: now,
  issuedAt: now,
  expiresAt: new Date("2027-01-24T15:00:00.000Z"),
  validityDays: 60,
  stampIds: [1, 2, 3, 4, 5],
  idempotencyKey: "loyalty-milestone:1:1-2-3-4-5",
};

const welcome: LoyaltyRewardIssue = {
  ...milestone,
  type: "WELCOME",
  discountPercent: 10,
  maximumDiscount: 20000,
  protectTechnicianCommissions: false,
  requiredStamps: 0,
  validityDays: 30,
  expiresAt: new Date("2026-12-25T15:00:00.000Z"),
  stampIds: [],
  idempotencyKey: "loyalty-welcome:1",
};

function reward(
  issue: LoyaltyRewardIssue = milestone,
  changes: Partial<LoyaltyReward> = {},
): LoyaltyReward {
  const { stampIds, ...data } = issue;

  assert.equal(stampIds.length, issue.requiredStamps);

  return {
    ...data,
    id: 100,
    redeemedAt: null,
    expiredAt: null,
    revokedAt: null,
    reason: null,
    createdAt: now,
    updatedAt: now,
    ...changes,
  };
}

type MockOptions = {
  failRead?: boolean;
  failWrite?: boolean;
};

function createMockTransaction(
  records: LoyaltyReward[] = [],
  options: MockOptions = {},
) {
  const calls: string[] = [];

  const rewards = records.map((record) => ({ ...record }));

  const tx = {
    loyaltyReward: {
      findUnique: async (args: {
        where: {
          idempotencyKey: string;
        };
      }) => {
        calls.push("FIND_REWARD");

        if (options.failRead) {
          throw new Error("Simulated reward read failure");
        }

        return (
          rewards.find(
            (record) => record.idempotencyKey === args.where.idempotencyKey,
          ) ?? null
        );
      },

      findMany: async (args: {
        where: {
          memberId: number;
          type: string;
        };
        orderBy: {
          id: "asc";
        };
        take: number;
      }) => {
        calls.push("FIND_WELCOME");

        if (options.failRead) {
          throw new Error("Simulated reward read failure");
        }

        return rewards
          .filter(
            (record) =>
              record.memberId === args.where.memberId &&
              record.type === args.where.type,
          )
          .sort((first, second) => first.id - second.id)
          .slice(0, args.take);
      },

      create: async (args: {
        data: Omit<
          LoyaltyReward,
          | "id"
          | "redeemedAt"
          | "expiredAt"
          | "revokedAt"
          | "reason"
          | "createdAt"
          | "updatedAt"
        >;
      }) => {
        calls.push("CREATE_REWARD");

        if (options.failWrite) {
          throw new Error("Simulated reward write failure");
        }

        const record: LoyaltyReward = {
          ...args.data,
          id: Math.max(0, ...rewards.map((item) => item.id)) + 1,
          redeemedAt: null,
          expiredAt: null,
          revokedAt: null,
          reason: null,
          createdAt: now,
          updatedAt: now,
        };

        rewards.push(record);

        return record;
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    rewards,
  };
}

test("accepts valid milestone reward terms", () => {
  assert.doesNotThrow(() => validatePreparedLoyaltyReward(milestone));
});

test("accepts valid welcome reward terms", () => {
  assert.doesNotThrow(() => validatePreparedLoyaltyReward(welcome));
});

test("creates a milestone reward", async () => {
  const db = createMockTransaction();

  const result = await persistLoyaltyReward(db.tx, milestone);

  assert.equal(result.duplicate, false);
  assert.equal(result.record.type, "VISIT_MILESTONE");
  assert.equal(result.record.status, "AVAILABLE");
  assert.equal(result.record.requiredStamps, 5);
  assert.equal(db.rewards.length, 1);

  assert.deepEqual(db.calls, ["FIND_REWARD", "CREATE_REWARD"]);
});

test("creates a lifetime welcome reward", async () => {
  const db = createMockTransaction();

  const result = await persistLoyaltyReward(db.tx, welcome);

  assert.equal(result.duplicate, false);
  assert.equal(result.record.type, "WELCOME");
  assert.equal(result.record.requiredStamps, 0);

  assert.deepEqual(db.calls, ["FIND_REWARD", "FIND_WELCOME", "CREATE_REWARD"]);
});

test("preserves immutable financial reward terms", async () => {
  const db = createMockTransaction();

  const { record } = await persistLoyaltyReward(db.tx, milestone);

  assert.equal(record.discountPercent, 20);
  assert.equal(record.maximumDiscount, 40000);
  assert.equal(record.minimumPurchase, 60000);
  assert.equal(record.protectTechnicianCommissions, true);
  assert.equal(record.programVersion, 1);
  assert.equal(record.validityDays, 60);
});

test("preserves the original reward timestamps", async () => {
  const db = createMockTransaction();

  const { record } = await persistLoyaltyReward(db.tx, milestone);

  assert.equal(record.earnedAt.getTime(), milestone.earnedAt.getTime());

  assert.equal(record.issuedAt.getTime(), milestone.issuedAt.getTime());

  assert.equal(record.expiresAt.getTime(), milestone.expiresAt.getTime());
});

test("recognizes an identical prepared reward", () => {
  assert.equal(isSameLoyaltyRewardIssue(reward(), milestone), true);
});

test("returns an existing reward on an identical retry", async () => {
  const existing = reward();

  const db = createMockTransaction([existing]);

  const result = await persistLoyaltyReward(db.tx, milestone);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.id, existing.id);
  assert.equal(db.rewards.length, 1);

  assert.deepEqual(db.calls, ["FIND_REWARD"]);
});

test("repeated persistence creates only one reward", async () => {
  const db = createMockTransaction();

  const first = await persistLoyaltyReward(db.tx, milestone);

  const second = await persistLoyaltyReward(db.tx, milestone);

  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(first.record.id, second.record.id);
  assert.equal(db.rewards.length, 1);
});

test("preserves redeemed reward status during retries", async () => {
  const db = createMockTransaction([
    reward(milestone, {
      status: "REDEEMED",
      redeemedAt: now,
    }),
  ]);

  const result = await persistLoyaltyReward(db.tx, milestone);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.status, "REDEEMED");
});

test("preserves expired reward status during retries", async () => {
  const db = createMockTransaction([
    reward(milestone, {
      status: "EXPIRED",
      expiredAt: milestone.expiresAt,
    }),
  ]);

  const result = await persistLoyaltyReward(db.tx, milestone);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.status, "EXPIRED");
});

test("does not restore revoked rewards during retries", async () => {
  const db = createMockTransaction([
    reward(milestone, {
      status: "REVOKED",
      revokedAt: now,
    }),
  ]);

  const result = await persistLoyaltyReward(db.tx, milestone);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.status, "REVOKED");
});

test("rejects conflicting financial terms", async () => {
  const db = createMockTransaction([reward()]);

  await assert.rejects(
    () =>
      persistLoyaltyReward(db.tx, {
        ...milestone,
        maximumDiscount: 30000,
      }),
    /LOYALTY_REWARD_IDEMPOTENCY_CONFLICT/,
  );

  assert.equal(db.rewards.length, 1);
});

test("rejects conflicting program versions", async () => {
  const db = createMockTransaction([reward()]);

  await assert.rejects(
    () =>
      persistLoyaltyReward(db.tx, {
        ...milestone,
        programVersion: 2,
      }),
    /LOYALTY_REWARD_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting issuance timestamps", async () => {
  const db = createMockTransaction([reward()]);

  await assert.rejects(
    () =>
      persistLoyaltyReward(db.tx, {
        ...milestone,
        issuedAt: new Date("2026-11-25T16:00:00.000Z"),
      }),
    /LOYALTY_REWARD_IDEMPOTENCY_CONFLICT/,
  );
});

test("accepts deterministic keys with reordered stamp IDs", () => {
  assert.doesNotThrow(() =>
    validatePreparedLoyaltyReward({
      ...milestone,
      stampIds: [5, 3, 1, 4, 2],
    }),
  );
});

test("rejects duplicate stamp identifiers", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        stampIds: [1, 2, 3, 4, 4],
      }),
    /LOYALTY_INVALID_REWARD_STAMP_IDS/,
  );
});

test("rejects invalid stamp identifiers", () => {
  for (const stampId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () =>
        validatePreparedLoyaltyReward({
          ...milestone,
          stampIds: [1, 2, 3, 4, stampId],
        }),
      /LOYALTY_INVALID_REWARD_STAMP_IDS/,
    );
  }
});

test("rejects insufficient milestone stamp identifiers", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        stampIds: [1, 2, 3, 4],
      }),
    /LOYALTY_INVALID_MILESTONE_STAMP_REQUIREMENT/,
  );
});

test("rejects milestone rewards requiring zero stamps", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        requiredStamps: 0,
        stampIds: [],
      }),
    /LOYALTY_INVALID_MILESTONE_STAMP_REQUIREMENT/,
  );
});

test("rejects welcome rewards requiring stamps", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...welcome,
        requiredStamps: 1,
        stampIds: [1],
      }),
    /LOYALTY_INVALID_WELCOME_STAMP_REQUIREMENT/,
  );
});

test("rejects invalid required stamp counts", () => {
  for (const requiredStamps of [-1, 1.5, Infinity, 2_147_483_648]) {
    assert.throws(
      () =>
        validatePreparedLoyaltyReward({
          ...milestone,
          requiredStamps,
        }),
      /LOYALTY_INVALID_REQUIRED_STAMPS/,
    );
  }
});

test("rejects invalid membership identifiers", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        memberId: 0,
      }),
    /LOYALTY_INVALID_REWARD_MEMBER_ID/,
  );
});

test("rejects invalid program versions", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        programVersion: 0,
      }),
    /LOYALTY_INVALID_PROGRAM_VERSION/,
  );
});

test("rejects unsupported automatic reward types", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        type: "MANUAL",
      } as unknown as LoyaltyRewardIssue),
    /LOYALTY_INVALID_REWARD_TYPE/,
  );
});

test("rejects invalid initial reward statuses", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        status: "REDEEMED" as LoyaltyRewardIssue["status"],
      }),
    /LOYALTY_INVALID_INITIAL_REWARD_STATUS/,
  );
});

test("rejects invalid financial reward terms", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        discountPercent: 101,
      }),
    /LOYALTY_INVALID_REWARD_TERMS/,
  );
});

test("rejects unprotected milestone technician commissions", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        protectTechnicianCommissions: false,
      }),
    /LOYALTY_INVALID_REWARD_COMMISSION_POLICY/,
  );
});

test("rejects invalid reward dates", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        earnedAt: new Date("invalid"),
      }),
    /LOYALTY_INVALID_REWARD_TIMESTAMPS/,
  );
});

test("rejects issuance before the reward was earned", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        issuedAt: new Date(now.getTime() - 1),
      }),
    /LOYALTY_INVALID_REWARD_TIMESTAMPS/,
  );
});

test("rejects reward expiration before issuance", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        expiresAt: now,
      }),
    /LOYALTY_INVALID_REWARD_TIMESTAMPS/,
  );
});

test("rejects invalid reward validity periods", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        validityDays: 0,
      }),
    /LOYALTY_INVALID_REWARD_VALIDITY/,
  );
});

test("rejects inconsistent reward expiration dates", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        expiresAt: new Date("2027-01-25T15:00:00.000Z"),
      }),
    /LOYALTY_INVALID_REWARD_EXPIRATION/,
  );
});

test("rejects arbitrary milestone idempotency keys", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...milestone,
        idempotencyKey: "invalid-key",
      }),
    /LOYALTY_INVALID_REWARD_IDEMPOTENCY_KEY/,
  );
});

test("rejects arbitrary welcome idempotency keys", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...welcome,
        idempotencyKey: "invalid-welcome-key",
      }),
    /LOYALTY_INVALID_REWARD_IDEMPOTENCY_KEY/,
  );
});

test("returns null when no lifetime welcome reward exists", async () => {
  const db = createMockTransaction();

  const result = await loadLifetimeWelcomeReward(db.tx, 1);

  assert.equal(result, null);
});

test("loads lifetime welcome rewards regardless of status", async () => {
  for (const status of [
    "AVAILABLE",
    "REDEEMED",
    "EXPIRED",
    "REVOKED",
  ] as const) {
    const db = createMockTransaction([reward(welcome, { status })]);

    const result = await loadLifetimeWelcomeReward(db.tx, 1);

    assert.equal(result?.status, status);
  }
});

test("ignores milestone rewards during welcome lookup", async () => {
  const db = createMockTransaction([reward()]);

  const result = await loadLifetimeWelcomeReward(db.tx, 1);

  assert.equal(result, null);
});

test("ignores welcome rewards belonging to other members", async () => {
  const db = createMockTransaction([
    reward(welcome, {
      memberId: 2,
      idempotencyKey: "loyalty-welcome:2",
    }),
  ]);

  const result = await loadLifetimeWelcomeReward(db.tx, 1);

  assert.equal(result, null);
});

test("rejects inconsistent duplicate lifetime welcome rewards", async () => {
  const db = createMockTransaction([
    reward(welcome),
    reward(welcome, {
      id: 101,
      idempotencyKey: "legacy-welcome:1",
    }),
  ]);

  await assert.rejects(
    () => loadLifetimeWelcomeReward(db.tx, 1),
    /LOYALTY_DUPLICATE_WELCOME_REWARDS/,
  );
});

test("prevents another welcome reward after previous issuance", async () => {
  const db = createMockTransaction([
    reward(welcome, {
      status: "REDEEMED",
      redeemedAt: now,
      idempotencyKey: "legacy-welcome:1",
    }),
  ]);

  await assert.rejects(
    () => persistLoyaltyReward(db.tx, welcome),
    /LOYALTY_WELCOME_REWARD_ALREADY_ISSUED/,
  );

  assert.equal(db.rewards.length, 1);
});

test("rejects invalid reward input before database operations", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      persistLoyaltyReward(db.tx, {
        ...milestone,
        memberId: 0,
      }),
    /LOYALTY_INVALID_REWARD_MEMBER_ID/,
  );

  assert.deepEqual(db.calls, []);
});

test("propagates database read failures", async () => {
  const db = createMockTransaction([], { failRead: true });

  await assert.rejects(
    () => persistLoyaltyReward(db.tx, milestone),
    /Simulated reward read failure/,
  );

  assert.equal(db.rewards.length, 0);
});

test("propagates database write failures", async () => {
  const db = createMockTransaction([], { failWrite: true });

  await assert.rejects(
    () => persistLoyaltyReward(db.tx, milestone),
    /Simulated reward write failure/,
  );

  assert.equal(db.rewards.length, 0);
});

test("does not mutate the prepared reward input", async () => {
  const original = JSON.stringify(milestone);

  const db = createMockTransaction();

  await persistLoyaltyReward(db.tx, milestone);

  assert.equal(JSON.stringify(milestone), original);
});

test("rejects fully protected welcome rewards", () => {
  assert.throws(
    () =>
      validatePreparedLoyaltyReward({
        ...welcome,
        protectTechnicianCommissions: true,
      }),
    /LOYALTY_INVALID_REWARD_COMMISSION_POLICY/,
  );
});

test("persists welcome rewards without commission protection", async () => {
  const db = createMockTransaction();

  const result = await persistLoyaltyReward(db.tx, welcome);

  assert.equal(result.duplicate, false);
  assert.equal(result.record.type, "WELCOME");
  assert.equal(result.record.protectTechnicianCommissions, false);
});
