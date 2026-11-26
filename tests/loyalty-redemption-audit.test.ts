import assert from "node:assert/strict";
import { test } from "node:test";

import {
  Prisma,
  type LoyaltyReward,
  type LoyaltyRedemption,
  type LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  getLoyaltyRedemptionAuditKey,
  recordLoyaltyRedemptionAudit,
  type LoyaltyRedemptionAuditInput,
} from "../src/lib/loyalty/redemption-audit";

import { calculateLoyaltyDiscount } from "../src/lib/loyalty/discounts";

import { getLoyaltyLocalDate } from "../src/lib/loyalty/dates";

const now = new Date("2026-11-25T15:00:00.000Z");

function milestone(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
  return {
    id: 100,
    memberId: 1,
    type: "VISIT_MILESTONE",
    status: "REDEEMED",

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

    redeemedAt: now,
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

    recordedByUserId: 7,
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
  audits?: LoyaltyAuditLog[];
  failRead?: string;
  failAuditWrite?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const member =
    options.member === undefined
      ? { id: 1, customerId: 10 }
      : structuredClone(options.member);

  const rewards = structuredClone(options.rewards ?? [milestone()]);

  const redemptions = structuredClone(options.redemptions ?? [redemption()]);

  const audits = structuredClone(options.audits ?? []);

  function recordRead(name: string) {
    calls.push(name);

    if (options.failRead === name) {
      throw new Error(`Simulated read failure: ${name}`);
    }
  }

  const tx = {
    loyaltyMember: {
      findUnique: async (args: { where: { id: number } }) => {
        recordRead("FIND_MEMBER");

        return member?.id === args.where.id ? structuredClone(member) : null;
      },
    },

    loyaltyRedemption: {
      findUnique: async (args: { where: { id: number } }) => {
        recordRead("FIND_REDEMPTION");

        return structuredClone(
          redemptions.find((record) => record.id === args.where.id) ?? null,
        );
      },

      findMany: async (args: {
        where: {
          rewardId: number;
          status: { in: string[] };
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
    },

    loyaltyAuditLog: {
      findUnique: async (args: {
        where: {
          idempotencyKey: string;
        };
      }) => {
        recordRead("FIND_AUDIT");

        return structuredClone(
          audits.find(
            (audit) => audit.idempotencyKey === args.where.idempotencyKey,
          ) ?? null,
        );
      },

      create: async (args: { data: Record<string, unknown> }) => {
        calls.push("CREATE_AUDIT");

        if (options.failAuditWrite) {
          throw new Error("Simulated redemption audit write failure");
        }

        const audit = {
          ...args.data,

          previousState:
            args.data.previousState === Prisma.DbNull
              ? null
              : args.data.previousState,

          newState:
            args.data.newState === Prisma.DbNull ? null : args.data.newState,

          metadata:
            args.data.metadata === Prisma.DbNull ? null : args.data.metadata,

          id: Math.max(0, ...audits.map((item) => item.id)) + 1,

          createdAt: now,
        } as unknown as LoyaltyAuditLog;

        audits.push(audit);

        return structuredClone(audit);
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    rewards,
    redemptions,
    audits,
  };
}

const validInput: LoyaltyRedemptionAuditInput = {
  redemptionId: 1,
  memberId: 1,
  customerId: 10,
  rewardId: 100,
};

function recordAudit(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyRedemptionAuditInput> = {},
) {
  return recordLoyaltyRedemptionAudit(tx, {
    ...validInput,
    ...changes,
  });
}

function snapshotObject(value: unknown): Record<string, unknown> {
  assert.ok(
    value !== null && typeof value === "object" && !Array.isArray(value),
  );

  return value as Record<string, unknown>;
}

// Deterministic audit keys.

test("generates a deterministic redemption audit key", () => {
  assert.equal(
    getLoyaltyRedemptionAuditKey(1),
    "loyalty-audit:reward-redeemed:1",
  );
});

test("rejects invalid redemption audit identifiers", () => {
  for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => getLoyaltyRedemptionAuditKey(id),
      /LOYALTY_INVALID_REDEMPTION_ID/,
    );
  }
});

test("uses different audit keys for separate redemptions", () => {
  assert.notEqual(
    getLoyaltyRedemptionAuditKey(1),
    getLoyaltyRedemptionAuditKey(2),
  );
});

// Successful audit creation.

test("creates an immutable reward redemption audit", async () => {
  const db = createMockTransaction();

  const result = await recordAudit(db.tx);

  assert.equal(result.duplicate, false);
  assert.equal(result.record.action, "REWARD_REDEEMED");
  assert.equal(result.record.entityType, "LoyaltyReward");
  assert.equal(result.record.entityId, 100);
  assert.equal(result.record.memberId, 1);
  assert.equal(db.audits.length, 1);
});

test("preserves the responsible staff member", async () => {
  const db = createMockTransaction();

  const result = await recordAudit(db.tx);

  assert.equal(result.record.actorUserId, 7);
});

test("preserves the original reward lifecycle transition", async () => {
  const db = createMockTransaction();

  const result = await recordAudit(db.tx);

  assert.deepEqual(result.record.previousState, {
    status: "AVAILABLE",
    redeemedAt: null,
  });

  const state = snapshotObject(result.record.newState);

  assert.equal(state.status, "REDEEMED");
  assert.equal(state.redeemedAt, now.toISOString());
});

test("preserves milestone redemption financial amounts", async () => {
  const db = createMockTransaction();

  const result = await recordAudit(db.tx);
  const state = snapshotObject(result.record.newState);

  assert.equal(state.rewardType, "VISIT_MILESTONE");
  assert.equal(state.eligibleSubtotal, 100000);
  assert.equal(state.discountPercent, 20);
  assert.equal(state.discountAmount, 20000);
  assert.equal(state.finalEligibleAmount, 80000);
  assert.equal(state.maximumDiscount, 40000);
  assert.equal(state.minimumPurchase, 60000);
});

test("preserves full milestone commission protection", async () => {
  const db = createMockTransaction();

  const result = await recordAudit(db.tx);
  const state = snapshotObject(result.record.newState);

  assert.equal(state.protectTechnicianCommissions, true);
  assert.equal(state.protectedCommissionBaseAmount, 20000);
});

test("records welcome rewards without commission protection", async () => {
  const reward = welcome();

  const db = createMockTransaction({
    rewards: [reward],
    redemptions: [redemption(reward)],
  });

  const result = await recordAudit(db.tx, {
    rewardId: reward.id,
  });

  const state = snapshotObject(result.record.newState);

  assert.equal(state.rewardType, "WELCOME");
  assert.equal(state.discountPercent, 10);
  assert.equal(state.discountAmount, 10000);
  assert.equal(state.finalEligibleAmount, 90000);
  assert.equal(state.protectTechnicianCommissions, false);
  assert.equal(state.protectedCommissionBaseAmount, 0);
});

test("preserves the original reward expiration", async () => {
  const reward = milestone();

  const db = createMockTransaction({
    rewards: [reward],
  });

  const result = await recordAudit(db.tx);
  const state = snapshotObject(result.record.newState);

  assert.equal(state.rewardExpiresAt, reward.expiresAt.toISOString());
});

test("preserves redemption and sale identifiers", async () => {
  const db = createMockTransaction();

  const result = await recordAudit(db.tx);
  const metadata = snapshotObject(result.record.metadata);

  assert.equal(metadata.redemptionId, 1);
  assert.equal(metadata.saleId, 500);
  assert.equal(metadata.rewardId, 100);
  assert.equal(metadata.customerId, 10);
  assert.equal(metadata.redemptionDate, "2026-11-25");
});

test("preserves issuance and redemption program versions", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        programVersion: 2,
      }),
    ],
  });

  const result = await recordAudit(db.tx);
  const metadata = snapshotObject(result.record.metadata);

  assert.equal(result.record.programVersion, 2);
  assert.equal(metadata.rewardProgramVersion, 1);
});

// Idempotency.

test("repeated audit creation returns the original record", async () => {
  const db = createMockTransaction();

  const first = await recordAudit(db.tx);
  const second = await recordAudit(db.tx);

  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);

  assert.deepEqual(first.record, second.record);
  assert.equal(db.audits.length, 1);
});

test("identical retries write only one audit event", async () => {
  const db = createMockTransaction();

  await recordAudit(db.tx);
  await recordAudit(db.tx);
  await recordAudit(db.tx);

  assert.equal(db.calls.filter((call) => call === "CREATE_AUDIT").length, 1);
});

test("rejects conflicting existing audit snapshots", async () => {
  const original = createMockTransaction();

  const result = await recordAudit(original.tx);

  const conflictingAudit: LoyaltyAuditLog = {
    ...result.record,
    newState: {
      ...snapshotObject(result.record.newState),
      discountAmount: 99999,
    } as Prisma.JsonObject,
  };

  const db = createMockTransaction({
    audits: [conflictingAudit],
  });

  await assert.rejects(() => recordAudit(db.tx));

  assert.equal(db.audits.length, 1);
  assert.ok(!db.calls.includes("CREATE_AUDIT"));
});

test("restored rewards can have separate redemption audit events", async () => {
  const original = createMockTransaction();

  const first = await recordAudit(original.tx);

  const db = createMockTransaction({
    audits: [first.record],

    redemptions: [
      redemption(milestone(), {
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),

      redemption(milestone(), {
        id: 2,
        saleId: 501,
        idempotencyKey: "loyalty-redemption:checkout:501",
      }),
    ],
  });

  const second = await recordAudit(db.tx, {
    redemptionId: 2,
  });

  assert.equal(second.duplicate, false);
  assert.equal(db.audits.length, 2);

  assert.notEqual(first.record.idempotencyKey, second.record.idempotencyKey);
});

// Identity protection.

test("rejects invalid audit identities before querying", async () => {
  const db = createMockTransaction();

  for (const changes of [
    { memberId: 0 },
    { customerId: -1 },
    { rewardId: 1.5 },
  ]) {
    await assert.rejects(
      () => recordAudit(db.tx, changes),
      /LOYALTY_INVALID_REDEMPTION_AUDIT_IDENTITY/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects missing membership records", async () => {
  const db = createMockTransaction({
    member: null,
  });

  await assert.rejects(
    () => recordAudit(db.tx),
    /LOYALTY_REDEMPTION_AUDIT_MEMBER_MISMATCH/,
  );
});

test("rejects mismatched customer identity", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => recordAudit(db.tx, { customerId: 20 }),
    /LOYALTY_REDEMPTION_AUDIT_MEMBER_MISMATCH/,
  );
});

test("rejects missing redemption records", async () => {
  const db = createMockTransaction({
    redemptions: [],
  });

  await assert.rejects(
    () => recordAudit(db.tx),
    /LOYALTY_REDEMPTION_NOT_FOUND/,
  );
});

test("rejects mismatched redemption membership and reward identities", async () => {
  for (const changes of [{ memberId: 2 }, { rewardId: 999 }]) {
    const db = createMockTransaction({
      redemptions: [redemption(milestone(), changes)],
    });

    await assert.rejects(
      () => recordAudit(db.tx),
      /LOYALTY_REDEMPTION_AUDIT_IDENTITY_MISMATCH/,
    );
  }
});

test("rejects invalid redemption idempotency keys", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        idempotencyKey: "invalid-key",
      }),
    ],
  });

  await assert.rejects(
    () => recordAudit(db.tx),
    /LOYALTY_INVALID_REDEMPTION_IDEMPOTENCY_KEY/,
  );
});

// Reward and redemption lifecycle protection.

test("rejects reversed or review-required redemptions", async () => {
  for (const status of ["REVERSED", "REQUIRES_REVIEW"] as const) {
    const db = createMockTransaction({
      redemptions: [redemption(milestone(), { status })],
    });

    await assert.rejects(
      () => recordAudit(db.tx),
      /LOYALTY_REDEMPTION_NOT_COMPLETED/,
    );
  }
});

test("rejects inconsistent completed redemption fields", async () => {
  for (const changes of [
    { reversedAt: now },
    { reversalReason: "Unexpected reversal" },
    { reviewReason: "Unexpected review" },
  ]) {
    const db = createMockTransaction({
      redemptions: [redemption(milestone(), changes)],
    });

    await assert.rejects(
      () => recordAudit(db.tx),
      /LOYALTY_REDEMPTION_NOT_COMPLETED/,
    );
  }
});

test("rejects missing reward records", async () => {
  const db = createMockTransaction({
    rewards: [],
  });

  await assert.rejects(() => recordAudit(db.tx), /LOYALTY_REWARD_NOT_FOUND/);
});

test("does not audit a reward before consumption", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone({
        status: "AVAILABLE",
        redeemedAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => recordAudit(db.tx),
    /LOYALTY_REDEMPTION_AUDIT_REWARD_NOT_CONSUMED/,
  );

  assert.equal(db.audits.length, 0);
});

test("rejects expired and revoked reward statuses", async () => {
  for (const status of ["EXPIRED", "REVOKED"] as const) {
    const db = createMockTransaction({
      rewards: [milestone({ status })],
    });

    await assert.rejects(
      () => recordAudit(db.tx),
      /LOYALTY_REDEMPTION_AUDIT_REWARD_NOT_CONSUMED/,
    );
  }
});

test("rejects inconsistent redeemed reward timestamps", async () => {
  for (const changes of [
    { redeemedAt: null },
    { redeemedAt: new Date(now.getTime() - 1000) },
    { expiredAt: now },
    { revokedAt: now },
  ]) {
    const db = createMockTransaction({
      rewards: [milestone(changes)],
    });

    await assert.rejects(
      () => recordAudit(db.tx),
      /LOYALTY_REDEMPTION_AUDIT_REWARD_NOT_CONSUMED/,
    );
  }
});

test("rejects multiple effective redemptions for the same reward", async () => {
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
    () => recordAudit(db.tx),
    /LOYALTY_INCONSISTENT_REWARD_REDEMPTIONS/,
  );
});

// Financial integrity.

test("rejects manipulated discount and final payment amounts", async () => {
  for (const changes of [
    { discountAmount: 30000 },
    { finalEligibleAmount: 70000 },
  ]) {
    const db = createMockTransaction({
      redemptions: [redemption(milestone(), changes)],
    });

    await assert.rejects(
      () => recordAudit(db.tx),
      /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
    );

    assert.equal(db.audits.length, 0);
  }
});

test("rejects missing milestone commission protection", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        protectedCommissionBaseAmount: 0,
      }),
    ],
  });

  await assert.rejects(
    () => recordAudit(db.tx),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects protected welcome discount snapshots", async () => {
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
      recordAudit(db.tx, {
        rewardId: reward.id,
      }),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects altered reward expiration snapshots", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(milestone(), {
        rewardExpiresAt: new Date("2027-02-01T15:00:00.000Z"),
      }),
    ],
  });

  await assert.rejects(
    () => recordAudit(db.tx),
    /LOYALTY_REDEMPTION_EXPIRATION_MISMATCH/,
  );
});

// Failure propagation and privacy.

test("propagates required database read failures", async () => {
  for (const name of [
    "FIND_MEMBER",
    "FIND_REDEMPTION",
    "FIND_REWARD",
    "FIND_EFFECTIVE_REDEMPTIONS",
    "FIND_AUDIT",
  ]) {
    const db = createMockTransaction({
      failRead: name,
    });

    await assert.rejects(
      () => recordAudit(db.tx),
      new RegExp(`Simulated read failure: ${name}`),
    );

    assert.equal(db.audits.length, 0);
  }
});

test("propagates audit write failures", async () => {
  const db = createMockTransaction({
    failAuditWrite: true,
  });

  await assert.rejects(
    () => recordAudit(db.tx),
    /Simulated redemption audit write failure/,
  );

  assert.equal(db.audits.length, 0);
});

test("does not include unnecessary personal information in audit snapshots", async () => {
  const db = createMockTransaction();

  const result = await recordAudit(db.tx);

  for (const snapshot of [
    result.record.previousState,
    result.record.newState,
    result.record.metadata,
  ]) {
    const keys = Object.keys(snapshotObject(snapshot));

    for (const key of keys) {
      assert.ok(!/phone|email|customername|password|token|otp/i.test(key));
    }
  }
});

test("does not modify reward or redemption records", async () => {
  const db = createMockTransaction();

  const before = structuredClone({
    rewards: db.rewards,
    redemptions: db.redemptions,
  });

  await recordAudit(db.tx);

  assert.deepEqual(
    {
      rewards: db.rewards,
      redemptions: db.redemptions,
    },
    before,
  );
});

test("does not mutate the supplied audit input", async () => {
  const db = createMockTransaction();

  const input = { ...validInput };
  const before = structuredClone(input);

  await recordLoyaltyRedemptionAudit(db.tx, input);

  assert.deepEqual(input, before);
});
