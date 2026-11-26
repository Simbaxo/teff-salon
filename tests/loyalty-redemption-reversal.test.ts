import assert from "node:assert/strict";
import { test } from "node:test";

import {
  Prisma,
  type LoyaltyReward,
  type LoyaltyRedemption,
  type LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  reverseLoyaltyRedemption,
  getLoyaltyRedemptionReversalAuditKey,
  type LoyaltyRedemptionReversalInput,
} from "../src/lib/loyalty/redemption-reversal";

const issuedAt = new Date("2026-11-10T15:00:00.000Z");
const redeemedAt = new Date("2026-11-20T15:00:00.000Z");
const now = new Date("2026-11-25T15:00:00.000Z");
const expiresAt = new Date("2027-01-09T15:00:00.000Z");

function createReward(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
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

    earnedAt: issuedAt,
    issuedAt,
    expiresAt,
    validityDays: 60,

    redeemedAt,
    expiredAt: null,
    revokedAt: null,

    reason: null,

    idempotencyKey: "loyalty-milestone:1:1-2-3-4-5",

    createdAt: issuedAt,
    updatedAt: redeemedAt,

    ...changes,
  };
}

function createRedemption(
  changes: Partial<LoyaltyRedemption> = {},
): LoyaltyRedemption {
  return {
    id: 20,
    memberId: 1,
    rewardId: 100,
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

    rewardExpiresAt: expiresAt,

    recordedByUserId: 7,
    redeemedAt,

    reversedAt: null,
    reversalReason: null,
    reviewReason: null,

    idempotencyKey: "loyalty-redemption:checkout:500",

    createdAt: redeemedAt,
    updatedAt: redeemedAt,

    ...changes,
  };
}

function createWelcomeReward(
  changes: Partial<LoyaltyReward> = {},
): LoyaltyReward {
  return createReward({
    type: "WELCOME",

    discountPercent: 10,
    maximumDiscount: 20000,
    protectTechnicianCommissions: false,

    requiredStamps: 0,

    expiresAt: new Date("2026-12-10T15:00:00.000Z"),

    validityDays: 30,

    idempotencyKey: "loyalty-welcome:1",

    ...changes,
  });
}

function createWelcomeRedemption(
  changes: Partial<LoyaltyRedemption> = {},
): LoyaltyRedemption {
  return createRedemption({
    discountPercent: 10,
    maximumDiscount: 20000,

    discountAmount: 10000,
    finalEligibleAmount: 90000,

    protectedCommissionBaseAmount: 0,

    rewardExpiresAt: new Date("2026-12-10T15:00:00.000Z"),

    ...changes,
  });
}

type MockOptions = {
  rewards?: LoyaltyReward[];
  redemptions?: LoyaltyRedemption[];
  audits?: LoyaltyAuditLog[];

  missingMember?: boolean;

  failRead?: string;
  failUpdate?: boolean;
  failAuditWrite?: boolean;

  updateConflict?: boolean;
  skipUpdate?: boolean;

  retainEffectiveRedemption?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const rewards = structuredClone(options.rewards ?? [createReward()]);

  const redemptions = structuredClone(
    options.redemptions ?? [createRedemption()],
  );

  const audits = structuredClone(options.audits ?? []);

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

        if (options.missingMember || args.where.id !== 1) {
          return null;
        }

        return {
          id: 1,
          customerId: 10,
        };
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

      findMany: async (args: {
        where: {
          rewardId: number;
          memberId?: number;
          status: {
            in: string[];
          };
        };

        take?: number;
      }) => {
        recordRead("FIND_EFFECTIVE_REDEMPTIONS");

        const records = redemptions
          .filter(
            (redemption) =>
              redemption.rewardId === args.where.rewardId &&
              (args.where.memberId === undefined ||
                redemption.memberId === args.where.memberId) &&
              (args.where.status.in.includes(redemption.status) ||
                options.retainEffectiveRedemption === true),
          )
          .sort((a, b) => a.id - b.id);

        return structuredClone(records.slice(0, args.take ?? records.length));
      },

      updateMany: async (args: {
        where: {
          id: number;
          memberId: number;
          rewardId: number;
          saleId: number;

          status: string;
          redeemedAt: Date;

          reversedAt: null;
          reversalReason: null;
          reviewReason: null;
        };

        data: Partial<LoyaltyRedemption>;
      }) => {
        calls.push("UPDATE_REDEMPTION");

        if (options.failUpdate) {
          throw new Error("Simulated redemption reversal update failure");
        }

        if (options.updateConflict) {
          return { count: 0 };
        }

        const where = args.where;

        const records = redemptions.filter(
          (redemption) =>
            redemption.id === where.id &&
            redemption.memberId === where.memberId &&
            redemption.rewardId === where.rewardId &&
            redemption.saleId === where.saleId &&
            redemption.status === where.status &&
            redemption.redeemedAt.getTime() === where.redeemedAt.getTime() &&
            redemption.reversedAt === where.reversedAt &&
            redemption.reversalReason === where.reversalReason &&
            redemption.reviewReason === where.reviewReason,
        );

        if (!options.skipUpdate) {
          for (const redemption of records) {
            Object.assign(redemption, args.data, {
              updatedAt: now,
            });
          }
        }

        return {
          count: records.length,
        };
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
          throw new Error("Simulated redemption reversal audit failure");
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

          id: Math.max(0, ...audits.map((record) => record.id)) + 1,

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

const validInput: LoyaltyRedemptionReversalInput = {
  memberId: 1,
  saleId: 500,

  correctedEligibleAmount: 0,
  fullyRefunded: true,

  reason: "Full refund",
  actorUserId: 8,

  programVersion: 1,
  now,
};

function reverse(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyRedemptionReversalInput> = {},
) {
  return reverseLoyaltyRedemption(tx, {
    ...validInput,
    ...changes,
  });
}

// Successful full refund reversals.

test("reverses a fully refunded milestone redemption", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx);

  assert.equal(result.status, "REVERSED");
  assert.equal(result.redemption?.status, "REVERSED");
  assert.equal(result.rewardRestorationRequired, true);
  assert.equal(result.requiresOwnerReview, false);
});

test("reverses a fully refunded welcome redemption", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "REVERSED");
  assert.equal(result.reward?.type, "WELCOME");
  assert.equal(result.rewardRestorationRequired, true);

  assert.equal(result.redemption?.protectedCommissionBaseAmount, 0);
});

test("preserves the original redemption financial snapshot", async () => {
  const original = createRedemption();

  const db = createMockTransaction({
    redemptions: [original],
  });

  const result = await reverse(db.tx);

  assert.deepEqual(result.redemption, {
    ...original,

    status: "REVERSED",
    reversedAt: now,
    reversalReason: "Full refund",

    updatedAt: now,
  });
});

test("preserves full milestone commission protection", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx);

  assert.equal(result.redemption?.protectedCommissionBaseAmount, 20000);

  assert.equal(result.redemption?.discountAmount, 20000);
});

test("preserves the shared welcome discount financial snapshot", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
  });

  const result = await reverse(db.tx);

  assert.equal(result.redemption?.discountAmount, 10000);

  assert.equal(result.redemption?.finalEligibleAmount, 90000);

  assert.equal(result.redemption?.protectedCommissionBaseAmount, 0);
});

test("does not independently restore the associated reward", async () => {
  const db = createMockTransaction();

  const original = structuredClone(db.rewards);

  const result = await reverse(db.tx);

  assert.deepEqual(db.rewards, original);
  assert.equal(result.reward?.status, "REDEEMED");
  assert.equal(result.rewardRestorationRequired, true);
});

test("preserves the original staff member responsible for redemption", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx);

  assert.equal(result.redemption?.recordedByUserId, 7);
  assert.equal(db.audits[0].actorUserId, 8);
});

test("preserves the original redemption and expiration timestamps", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx);

  assert.deepEqual(result.redemption?.redeemedAt, redeemedAt);

  assert.deepEqual(result.redemption?.rewardExpiresAt, expiresAt);

  assert.deepEqual(result.redemption?.reversedAt, now);
});

test("normalizes whitespace in reversal reasons", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    reason: "  Full refund  ",
  });

  assert.equal(result.redemption?.reversalReason, "Full refund");

  assert.equal(db.audits[0].reason, "Full refund");
});

// Expired reward handling.

test("reverses redemptions after original reward expiration", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    now: new Date("2027-01-10T15:00:00.000Z"),
  });

  assert.equal(result.status, "REVERSED");

  // The restoration service must resolve
  // the expired reward without reactivating it.
  assert.equal(result.rewardRestorationRequired, true);

  assert.equal(
    (db.audits[0].newState as Record<string, unknown>).rewardWithinValidity,
    false,
  );
});

test("recognizes the exact original reward expiration boundary", async () => {
  const db = createMockTransaction();

  await reverse(db.tx, {
    now: expiresAt,
  });

  assert.equal(
    (db.audits[0].newState as Record<string, unknown>).rewardWithinValidity,
    false,
  );
});

test("recognizes rewards still within their original validity", async () => {
  const db = createMockTransaction();

  await reverse(db.tx, {
    now: new Date(expiresAt.getTime() - 1),
  });

  assert.equal(
    (db.audits[0].newState as Record<string, unknown>).rewardWithinValidity,
    true,
  );
});

// Partial refunds and OWNER review.

test("partial refunds require OWNER review", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    fullyRefunded: false,
    correctedEligibleAmount: 50000,
    reason: "Partial refund",
  });

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");
  assert.equal(result.requiresOwnerReview, true);
  assert.equal(result.rewardRestorationRequired, false);

  assert.equal(db.redemptions[0].status, "COMPLETED");
  assert.equal(db.audits.length, 0);

  assert.ok(!db.calls.includes("UPDATE_REDEMPTION"));
});

test("partial welcome refunds require OWNER review", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
  });

  const result = await reverse(db.tx, {
    fullyRefunded: false,
    correctedEligibleAmount: 70000,
  });

  assert.equal(result.requiresOwnerReview, true);
  assert.equal(result.rewardRestorationRequired, false);
  assert.equal(db.redemptions[0].status, "COMPLETED");
});

test("preserves existing OWNER review requirements", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REQUIRES_REVIEW",
        reviewReason: "Previous partial refund",
      }),
    ],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");
  assert.equal(result.requiresOwnerReview, true);

  assert.equal(result.redemption?.reviewReason, "Previous partial refund");

  assert.ok(!db.calls.includes("UPDATE_REDEMPTION"));
});

// Missing records and ownership.

test("handles sales without redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "NOT_FOUND");
  assert.equal(result.redemption, null);
  assert.equal(result.reward, null);
  assert.equal(result.rewardRestorationRequired, false);

  assert.equal(db.audits.length, 0);
});

test("does not reverse another member's redemption", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        memberId: 2,
      }),
    ],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "NOT_FOUND");
  assert.equal(db.redemptions[0].status, "COMPLETED");

  assert.ok(!db.calls.includes("FIND_REWARD"));
  assert.ok(!db.calls.includes("UPDATE_REDEMPTION"));
});

test("rejects missing membership records", async () => {
  const db = createMockTransaction({
    missingMember: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_REVERSAL_MEMBER_NOT_FOUND/,
  );
});

test("rejects missing associated reward records", async () => {
  const db = createMockTransaction({
    rewards: [],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_REVERSAL_REWARD_NOT_FOUND/,
  );
});

test("rejects rewards belonging to another member", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_REVERSAL_REWARD_NOT_FOUND/,
  );
});

test("rejects unsupported manual reward types", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        type: "MANUAL",
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INVALID_REDEMPTION_REVERSAL_REWARD_TYPE/,
  );
});

test("rejects invalid original redemption identifiers", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        idempotencyKey: "incorrect-key",
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_REVERSAL_IDENTITY_MISMATCH/,
  );
});

// Duplicate reversal protection.

test("repeated reversals preserve original redemption history", async () => {
  const db = createMockTransaction();

  const first = await reverse(db.tx);
  const second = await reverse(db.tx);

  assert.equal(first.status, "REVERSED");
  assert.equal(second.status, "ALREADY_REVERSED");

  assert.deepEqual(first.redemption, second.redemption);

  assert.equal(second.rewardRestorationRequired, false);

  assert.equal(db.audits.length, 1);

  assert.equal(
    db.calls.filter((call) => call === "UPDATE_REDEMPTION").length,
    1,
  );
});

test("repeated requests preserve the original reversal reason", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  const result = await reverse(db.tx, {
    reason: "Different correction reason",
    now: new Date("2026-11-26T15:00:00.000Z"),
  });

  assert.equal(result.status, "ALREADY_REVERSED");

  assert.equal(result.redemption?.reversalReason, "Full refund");

  assert.deepEqual(result.redemption?.reversedAt, now);
  assert.equal(db.audits.length, 1);
});

test("repeated reversal does not modify an already restored reward", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  Object.assign(db.rewards[0], {
    status: "AVAILABLE",
    redeemedAt: null,
  });

  const before = structuredClone(db.rewards);

  const result = await reverse(db.tx);

  assert.equal(result.status, "ALREADY_REVERSED");
  assert.equal(result.rewardRestorationRequired, false);

  assert.deepEqual(db.rewards, before);
});

test("repeated reversal does not disturb a subsequent redemption", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  const laterRedemptionAt = new Date("2026-11-26T15:00:00.000Z");

  Object.assign(db.rewards[0], {
    status: "REDEEMED",
    redeemedAt: laterRedemptionAt,
  });

  db.redemptions.push(
    createRedemption({
      id: 21,
      saleId: 501,
      redemptionDate: "2026-11-26",
      redeemedAt: laterRedemptionAt,
      idempotencyKey: "loyalty-redemption:checkout:501",
    }),
  );

  const before = structuredClone({
    rewards: db.rewards,
    redemptions: db.redemptions,
  });

  const result = await reverse(db.tx, {
    now: laterRedemptionAt,
  });

  assert.equal(result.status, "ALREADY_REVERSED");

  assert.deepEqual(
    {
      rewards: db.rewards,
      redemptions: db.redemptions,
    },
    before,
  );
});

test("rejects an unexpected duplicate reversal audit", async () => {
  const first = createMockTransaction();

  await reverse(first.tx);

  const db = createMockTransaction({
    audits: first.audits,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_REVERSAL_AUDIT_CONFLICT/,
  );
});

// Immutable audit history.

test("generates a deterministic redemption reversal audit key", () => {
  assert.equal(
    getLoyaltyRedemptionReversalAuditKey(20),
    "loyalty-audit:redemption-reversed:20",
  );
});

test("rejects invalid reversal audit identifiers", () => {
  for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => getLoyaltyRedemptionReversalAuditKey(id),
      /LOYALTY_INVALID_REDEMPTION_ID/,
    );
  }
});

test("creates an immutable redemption reversal audit", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  assert.equal(db.audits.length, 1);

  const audit = db.audits[0];

  assert.equal(audit.action, "REDEMPTION_REVERSED");
  assert.equal(audit.entityType, "LoyaltyRedemption");
  assert.equal(audit.entityId, 20);
  assert.equal(audit.memberId, 1);
  assert.equal(audit.actorUserId, 8);
});

test("preserves original milestone financial amounts in the audit", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  assert.deepEqual(db.audits[0].previousState, {
    status: "COMPLETED",
    rewardId: 100,
    eligibleSubtotal: 100000,
    discountAmount: 20000,
    finalEligibleAmount: 80000,
    protectedCommissionBaseAmount: 20000,
    redeemedAt: redeemedAt.toISOString(),
    reversedAt: null,
  });

  assert.deepEqual(db.audits[0].newState, {
    status: "REVERSED",
    correctedEligibleAmount: 0,
    fullyRefunded: true,
    reversedAt: now.toISOString(),
    rewardWithinValidity: true,
  });
});

test("preserves original welcome commission amounts in the audit", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
  });

  await reverse(db.tx);

  assert.deepEqual(db.audits[0].previousState, {
    status: "COMPLETED",
    rewardId: 100,
    eligibleSubtotal: 100000,
    discountAmount: 10000,
    finalEligibleAmount: 90000,
    protectedCommissionBaseAmount: 0,
    redeemedAt: redeemedAt.toISOString(),
    reversedAt: null,
  });
});

test("preserves original and current program revisions", async () => {
  const db = createMockTransaction();

  await reverse(db.tx, {
    programVersion: 2,
  });

  assert.equal(db.audits[0].programVersion, 2);
  assert.equal(db.redemptions[0].programVersion, 1);

  assert.deepEqual(db.audits[0].metadata, {
    saleId: 500,
    rewardId: 100,
    rewardType: "VISIT_MILESTONE",
    originalRecordedByUserId: 7,
    originalProgramVersion: 1,
    originalRewardExpiresAt: expiresAt.toISOString(),
  });
});

test("updates redemption before creating the reversal audit", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  assert.ok(db.calls.indexOf("UPDATE_REDEMPTION") >= 0);

  assert.ok(
    db.calls.indexOf("CREATE_AUDIT") > db.calls.indexOf("UPDATE_REDEMPTION"),
  );
});

// Original financial snapshot validation.

test("rejects manipulated original discount amounts", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        discountAmount: 30000,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects manipulated original final eligible amounts", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        finalEligibleAmount: 70000,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects missing milestone commission protection", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        protectedCommissionBaseAmount: 0,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects protected welcome discount snapshots", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [
      createWelcomeRedemption({
        protectedCommissionBaseAmount: 10000,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects altered original reward expiration", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        rewardExpiresAt: new Date("2027-02-01T15:00:00.000Z"),
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_EXPIRATION_MISMATCH/,
  );
});

// Stored lifecycle integrity.

test("rejects completed redemptions with inconsistent reversal fields", async () => {
  for (const changes of [
    { reversedAt: now },
    { reversalReason: "Unexpected reversal" },
    { reviewReason: "Unexpected review" },
  ]) {
    const db = createMockTransaction({
      redemptions: [createRedemption(changes)],
    });

    await assert.rejects(
      () => reverse(db.tx),
      /LOYALTY_INCONSISTENT_COMPLETED_REDEMPTION/,
    );
  }
});

test("rejects reversed redemptions without reversal timestamps", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REVERSED",
        reversalReason: "Full refund",
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYTY_INCONSISTENT_REVERSED_REDEMPTION|LOYALTY_INCONSISTENT_REVERSED_REDEMPTION/,
  );
});

test("rejects inconsistent OWNER review records", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REQUIRES_REVIEW",
        reviewReason: null,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_REDEMPTION_REVIEW/,
  );
});

test("rejects completed redemptions with available rewards", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "AVAILABLE",
        redeemedAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_REDEEMED_REWARD/,
  );
});

test("rejects mismatched reward redemption timestamps", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        redeemedAt: new Date(redeemedAt.getTime() + 1000),
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_REDEEMED_REWARD/,
  );
});

test("rejects multiple effective redemptions for the same reward", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption(),

      createRedemption({
        id: 21,
        saleId: 501,
        idempotencyKey: "loyalty-redemption:checkout:501",
      }),
    ],
  });

  await assert.rejects(() => reverse(db.tx));

  assert.ok(!db.calls.includes("UPDATE_REDEMPTION"));
});

// Input validation.

test("rejects invalid reversal identities before querying", async () => {
  const db = createMockTransaction();

  for (const changes of [
    { memberId: 0 },
    { saleId: -1 },
    { memberId: 1.5 },
    { saleId: 2_147_483_648 },
  ]) {
    await assert.rejects(
      () => reverse(db.tx, changes),
      /LOYALTY_INVALID_REDEMPTION_REVERSAL_IDENTITY/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid reversal staff identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => reverse(db.tx, { actorUserId: 0 }),
    /LOYALTY_INVALID_ACTOR_ID/,
  );

  assert.equal(db.calls.length, 0);
});

test("rejects invalid program versions", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => reverse(db.tx, { programVersion: 0 }),
    /LOYALTY_INVALID_PROGRAM_VERSION/,
  );
});

test("rejects invalid corrected eligible amounts", async () => {
  const db = createMockTransaction();

  for (const amount of [-1, 50000.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(
      () =>
        reverse(db.tx, {
          correctedEligibleAmount: amount,
        }),
      /LOYALTY_INVALID_REDEMPTION_REVERSAL_AMOUNT/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects full refunds with remaining eligible revenue", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      reverse(db.tx, {
        correctedEligibleAmount: 10000,
      }),
    /LOYALTY_INVALID_REDEMPTION_REVERSAL_AMOUNT/,
  );
});

test("rejects empty and excessively long reversal reasons", async () => {
  const db = createMockTransaction();

  for (const reason of ["", "   ", "x".repeat(501)]) {
    await assert.rejects(
      () => reverse(db.tx, { reason }),
      /LOYALTY_INVALID_REDEMPTION_REVERSAL_REASON/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid reversal timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      reverse(db.tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_REDEMPTION_REVERSAL_TIMESTAMP/,
  );
});

test("rejects reversal before the original redemption", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      reverse(db.tx, {
        now: new Date(redeemedAt.getTime() - 1),
      }),
    /LOYALTY_INVALID_REDEMPTION_REVERSAL_TIMESTAMP/,
  );
});

// Database failure propagation.

test("propagates all required database read failures", async () => {
  for (const name of [
    "FIND_REDEMPTION",
    "FIND_MEMBER",
    "FIND_REWARD",
    "FIND_EFFECTIVE_REDEMPTIONS",
    "FIND_AUDIT",
  ]) {
    const db = createMockTransaction({
      failRead: name,
    });

    await assert.rejects(
      () => reverse(db.tx),
      new RegExp(`Simulated read failure: ${name}`),
    );
  }
});

test("propagates redemption reversal update failures", async () => {
  const db = createMockTransaction({
    failUpdate: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /Simulated redemption reversal update failure/,
  );

  assert.equal(db.audits.length, 0);
});

test("rejects conditional redemption update conflicts", async () => {
  const db = createMockTransaction({
    updateConflict: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_REVERSAL_CONFLICT/,
  );

  assert.equal(db.redemptions[0].status, "COMPLETED");
  assert.equal(db.audits.length, 0);
});

test("verifies final persisted redemption reversal state", async () => {
  const db = createMockTransaction({
    skipUpdate: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_REVERSAL_VERIFICATION_FAILED/,
  );

  assert.equal(db.audits.length, 0);
});

test("rejects reversals that fail to release the effective redemption", async () => {
  const db = createMockTransaction({
    retainEffectiveRedemption: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_REDEMPTION_REVERSAL_INCOMPLETE/,
  );

  assert.equal(db.audits.length, 0);
});

test("propagates audit failures to the surrounding transaction", async () => {
  const db = createMockTransaction({
    failAuditWrite: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /Simulated redemption reversal audit failure/,
  );

  assert.ok(db.calls.includes("UPDATE_REDEMPTION"));
  assert.ok(db.calls.includes("CREATE_AUDIT"));
});

test("does not mutate the supplied reversal input", async () => {
  const db = createMockTransaction();

  const input = structuredClone(validInput);
  const before = structuredClone(input);

  await reverseLoyaltyRedemption(db.tx, input);

  assert.deepEqual(input, before);
});
