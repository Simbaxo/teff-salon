import assert from "node:assert/strict";
import { test } from "node:test";

import {
  Prisma,
  type LoyaltyReward,
  type LoyaltyStamp,
  type LoyaltyRedemption,
  type LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  revokeLoyaltyEarnedReward,
  getLoyaltyRewardRevocationAuditKey,
  type LoyaltyRewardRevocationInput,
} from "../src/lib/loyalty/reward-revocation";

const earnedAt = new Date("2026-11-10T15:00:00.000Z");
const now = new Date("2026-11-25T15:00:00.000Z");
const expiresAt = new Date("2027-01-09T15:00:00.000Z");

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
    expiresAt,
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

function createReversedStamp(
  changes: Partial<LoyaltyStamp> = {},
): LoyaltyStamp {
  return {
    id: 10,
    memberId: 1,
    saleId: 500,
    rewardId: 100,

    status: "REVERSED",
    source: "CHECKOUT",

    visitDate: "2026-11-10",

    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,

    earnedAt,
    issuedAt: earnedAt,

    consumedAt: earnedAt,
    expiredAt: null,
    reversedAt: now,

    reason: "Full refund",

    idempotencyKey: "loyalty-stamp:checkout:1:500",

    createdAt: earnedAt,
    updatedAt: now,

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
    saleId: 600,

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
    redeemedAt: new Date("2026-11-20T15:00:00.000Z"),

    reversedAt: null,
    reversalReason: null,
    reviewReason: null,

    idempotencyKey: "loyalty-redemption:checkout:600",

    createdAt: earnedAt,
    updatedAt: earnedAt,

    ...changes,
  };
}

type MockOptions = {
  rewards?: LoyaltyReward[];
  stamps?: LoyaltyStamp[];
  redemptions?: LoyaltyRedemption[];
  audits?: LoyaltyAuditLog[];

  failRead?: string;
  failUpdate?: boolean;
  failAuditWrite?: boolean;

  updateConflict?: boolean;
  skipUpdate?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const rewards = structuredClone(options.rewards ?? [createReward()]);

  const stamps = structuredClone(options.stamps ?? [createReversedStamp()]);

  const redemptions = structuredClone(options.redemptions ?? []);

  const audits = structuredClone(options.audits ?? []);

  function recordRead(name: string) {
    calls.push(name);

    if (options.failRead === name) {
      throw new Error(`Simulated read failure: ${name}`);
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

      updateMany: async (args: {
        where: {
          id: number;
          memberId: number;
          type: string;
          status: string;

          redeemedAt: null;
          expiredAt: null;
          revokedAt: null;

          expiresAt: {
            gt: Date;
          };
        };

        data: Partial<LoyaltyReward>;
      }) => {
        calls.push("UPDATE_REWARD");

        if (options.failUpdate) {
          throw new Error("Simulated reward revocation update failure");
        }

        if (options.updateConflict) {
          return { count: 0 };
        }

        const where = args.where;

        const records = rewards.filter(
          (reward) =>
            reward.id === where.id &&
            reward.memberId === where.memberId &&
            reward.type === where.type &&
            reward.status === where.status &&
            reward.redeemedAt === where.redeemedAt &&
            reward.expiredAt === where.expiredAt &&
            reward.revokedAt === where.revokedAt &&
            reward.expiresAt > where.expiresAt.gt,
        );

        if (!options.skipUpdate) {
          for (const reward of records) {
            Object.assign(reward, args.data, {
              updatedAt: now,
            });
          }
        }

        return {
          count: records.length,
        };
      },
    },

    loyaltyStamp: {
      findUnique: async (args: {
        where: {
          id_memberId: {
            id: number;
            memberId: number;
          };
        };
      }) => {
        recordRead("FIND_STAMP");

        const identity = args.where.id_memberId;

        return structuredClone(
          stamps.find(
            (stamp) =>
              stamp.id === identity.id && stamp.memberId === identity.memberId,
          ) ?? null,
        );
      },
    },

    loyaltyRedemption: {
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
        recordRead("FIND_REDEMPTIONS");

        const records = redemptions
          .filter(
            (redemption) =>
              redemption.rewardId === args.where.rewardId &&
              (args.where.memberId === undefined ||
                redemption.memberId === args.where.memberId) &&
              args.where.status.in.includes(redemption.status),
          )
          .sort((a, b) => a.id - b.id);

        return structuredClone(records.slice(0, args.take ?? records.length));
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
          throw new Error("Simulated reward revocation audit failure");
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
    stamps,
    redemptions,
    audits,
  };
}

const validInput: LoyaltyRewardRevocationInput = {
  memberId: 1,
  rewardId: 100,
  reversedStampId: 10,

  reason: "Qualifying purchase refunded",
  actorUserId: 7,

  programVersion: 1,
  now,
};

function revoke(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyRewardRevocationInput> = {},
) {
  return revokeLoyaltyEarnedReward(tx, {
    ...validInput,
    ...changes,
  });
}

// Successful reward revocation.

test("revokes an unused milestone reward", async () => {
  const db = createMockTransaction();

  const result = await revoke(db.tx);

  assert.equal(result.status, "REVOKED");
  assert.equal(result.reward.status, "REVOKED");
  assert.equal(db.rewards[0].status, "REVOKED");
});

test("requests recovery of remaining valid stamps", async () => {
  const db = createMockTransaction();

  const result = await revoke(db.tx);

  assert.equal(result.stampRecoveryRequired, true);
  assert.equal(result.requiresOwnerReview, false);
});

test("preserves the original reward financial terms", async () => {
  const original = createReward();

  const db = createMockTransaction({
    rewards: [original],
  });

  const result = await revoke(db.tx);

  assert.deepEqual(result.reward, {
    ...original,
    status: "REVOKED",
    revokedAt: now,
    reason: "Qualifying purchase refunded",
    updatedAt: now,
  });
});

test("preserves full milestone commission protection", async () => {
  const db = createMockTransaction();

  const result = await revoke(db.tx);

  assert.equal(result.reward.protectTechnicianCommissions, true);
});

test("preserves the original reward expiration", async () => {
  const db = createMockTransaction();

  const result = await revoke(db.tx);

  assert.deepEqual(result.reward.expiresAt, expiresAt);
});

test("normalizes whitespace in revocation reasons", async () => {
  const db = createMockTransaction();

  const result = await revoke(db.tx, {
    reason: "  Full refund  ",
  });

  assert.equal(result.reward.reason, "Full refund");
  assert.equal(db.audits[0].reason, "Full refund");
});

test("does not modify another accumulated reward", async () => {
  const otherReward = createReward({
    id: 101,
    idempotencyKey: "loyalty-milestone:1:11-12-13-14-15",
  });

  const db = createMockTransaction({
    rewards: [createReward(), otherReward],
  });

  await revoke(db.tx);

  assert.equal(db.rewards[0].status, "REVOKED");
  assert.deepEqual(db.rewards[1], otherReward);
});

test("does not independently recover or modify stamps", async () => {
  const db = createMockTransaction();

  const before = structuredClone(db.stamps);

  await revoke(db.tx);

  assert.deepEqual(db.stamps, before);
});

// Existing reward lifecycle statuses.

test("previously redeemed rewards require OWNER review", async () => {
  const redemption = createRedemption();

  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "REDEEMED",
        redeemedAt: redemption.redeemedAt,
      }),
    ],

    redemptions: [redemption],
  });

  const result = await revoke(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.requiresOwnerReview, true);
  assert.equal(result.stampRecoveryRequired, false);

  assert.equal(db.rewards[0].status, "REDEEMED");
  assert.equal(db.audits.length, 0);
  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("expired rewards are not automatically reactivated", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "EXPIRED",
        expiresAt: now,
        expiredAt: now,
      }),
    ],
  });

  const result = await revoke(db.tx);

  assert.equal(result.status, "ALREADY_EXPIRED");
  assert.equal(result.stampRecoveryRequired, false);
  assert.equal(result.reward.status, "EXPIRED");

  assert.equal(db.audits.length, 0);
});

test("available rewards past expiration require review", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        expiresAt: new Date(now.getTime() - 1000),
      }),
    ],
  });

  const result = await revoke(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.stampRecoveryRequired, false);
  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("the exact reward expiration boundary prevents automatic revocation", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        expiresAt: now,
      }),
    ],
  });

  const result = await revoke(db.tx);

  assert.equal(result.requiresOwnerReview, true);
  assert.equal(result.stampRecoveryRequired, false);
});

test("allows revocation immediately before expiration", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        expiresAt: new Date(now.getTime() + 1),
      }),
    ],
  });

  const result = await revoke(db.tx);

  assert.equal(result.status, "REVOKED");
});

// Duplicate protection.

test("repeated revocation preserves the original reward", async () => {
  const db = createMockTransaction();

  const first = await revoke(db.tx);
  const second = await revoke(db.tx);

  assert.equal(first.status, "REVOKED");
  assert.equal(second.status, "ALREADY_REVOKED");

  assert.deepEqual(first.reward, second.reward);
  assert.equal(second.stampRecoveryRequired, false);

  assert.equal(db.audits.length, 1);

  assert.equal(db.calls.filter((call) => call === "UPDATE_REWARD").length, 1);
});

test("repeated requests preserve the original revocation reason", async () => {
  const db = createMockTransaction();

  await revoke(db.tx);

  const result = await revoke(db.tx, {
    reason: "Different explanation",
    now: new Date("2026-11-26T15:00:00.000Z"),
  });

  assert.equal(result.status, "ALREADY_REVOKED");

  assert.equal(result.reward.reason, validInput.reason);

  assert.deepEqual(result.reward.revokedAt, now);
});

test("rejects an unexpected duplicate revocation audit", async () => {
  const original = createMockTransaction();

  await revoke(original.tx);

  const db = createMockTransaction({
    audits: original.audits,
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_REWARD_REVOCATION_AUDIT_CONFLICT/,
  );
});

// Redemption integrity.

test("rejects available rewards with completed redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [createRedemption()],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_AVAILABLE_REWARD_ALREADY_REDEEMED/,
  );

  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("rejects available rewards with review-required redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REQUIRES_REVIEW",
        reviewReason: "Partial refund",
      }),
    ],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_AVAILABLE_REWARD_ALREADY_REDEEMED/,
  );
});

test("allows revocation when previous redemptions were reversed", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],
  });

  const result = await revoke(db.tx);

  assert.equal(result.status, "REVOKED");
});

test("rejects revoked rewards with effective redemptions", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "REVOKED",
        revokedAt: now,
        reason: "Full refund",
      }),
    ],

    redemptions: [createRedemption()],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_REVOKED_REWARD_HAS_REDEMPTION/,
  );
});

test("rejects expired rewards with effective redemptions", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "EXPIRED",
        expiresAt: now,
        expiredAt: now,
      }),
    ],

    redemptions: [createRedemption()],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_EXPIRED_REWARD_HAS_REDEMPTION/,
  );
});

// Reward and stamp ownership.

test("rejects missing rewards", async () => {
  const db = createMockTransaction({
    rewards: [],
  });

  await assert.rejects(() => revoke(db.tx), /LOYALTY_REWARD_NOT_FOUND/);
});

test("rejects rewards belonging to another member", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(() => revoke(db.tx), /LOYALTY_REWARD_NOT_FOUND/);
});

test("rejects welcome rewards in the earned reward revocation service", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        type: "WELCOME",
        requiredStamps: 0,
        discountPercent: 10,
        maximumDiscount: 20000,
        protectTechnicianCommissions: false,
      }),
    ],
  });

  await assert.rejects(() => revoke(db.tx), /LOYALTY_INVALID_EARNED_REWARD/);
});

test("rejects missing reversed stamps", async () => {
  const db = createMockTransaction({
    stamps: [],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_REWARD_REVOCATION_STAMP_MISMATCH/,
  );
});

test("rejects stamps associated with another reward", async () => {
  const db = createMockTransaction({
    stamps: [
      createReversedStamp({
        rewardId: 999,
      }),
    ],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_REWARD_REVOCATION_STAMP_MISMATCH/,
  );
});

test("rejects stamps belonging to another member", async () => {
  const db = createMockTransaction({
    stamps: [
      createReversedStamp({
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_REWARD_REVOCATION_STAMP_MISMATCH/,
  );
});

test("rejects stamps that have not been reversed", async () => {
  const db = createMockTransaction({
    stamps: [
      createReversedStamp({
        status: "CONSUMED",
        reversedAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_REWARD_REVOCATION_STAMP_NOT_REVERSED/,
  );
});

test("rejects reversed stamps without consumption history", async () => {
  const db = createMockTransaction({
    stamps: [
      createReversedStamp({
        consumedAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_REWARD_REVOCATION_STAMP_NOT_REVERSED/,
  );
});

test("rejects future stamp reversal timestamps", async () => {
  const db = createMockTransaction({
    stamps: [
      createReversedStamp({
        reversedAt: new Date(now.getTime() + 1000),
      }),
    ],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_REWARD_REVOCATION_STAMP_NOT_REVERSED/,
  );
});

// Immutable audit history.

test("generates a deterministic reward revocation audit key", () => {
  assert.equal(
    getLoyaltyRewardRevocationAuditKey(100),
    "loyalty-audit:reward-revoked:100",
  );
});

test("rejects invalid reward revocation audit identifiers", () => {
  for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => getLoyaltyRewardRevocationAuditKey(id),
      /LOYALTY_INVALID_REWARD_ID/,
    );
  }
});

test("creates an immutable reward revocation audit", async () => {
  const db = createMockTransaction();

  await revoke(db.tx);

  assert.equal(db.audits.length, 1);

  const audit = db.audits[0];

  assert.equal(audit.action, "REWARD_REVOKED");
  assert.equal(audit.entityType, "LoyaltyReward");
  assert.equal(audit.entityId, 100);
  assert.equal(audit.memberId, 1);
  assert.equal(audit.actorUserId, 7);
});

test("preserves financial reward terms in the audit", async () => {
  const db = createMockTransaction();

  await revoke(db.tx);

  assert.deepEqual(db.audits[0].previousState, {
    status: "AVAILABLE",
    discountPercent: 20,
    maximumDiscount: 40000,
    minimumPurchase: 60000,
    protectTechnicianCommissions: true,
    requiredStamps: 5,
    expiresAt: expiresAt.toISOString(),
    revokedAt: null,
  });

  assert.deepEqual(db.audits[0].newState, {
    status: "REVOKED",
    revokedAt: now.toISOString(),
    stampRecoveryRequired: true,
  });
});

test("preserves the original stamp reference and program version", async () => {
  const db = createMockTransaction();

  await revoke(db.tx, {
    programVersion: 2,
  });

  assert.equal(db.audits[0].programVersion, 2);
  assert.equal(db.rewards[0].programVersion, 1);

  assert.deepEqual(db.audits[0].metadata, {
    rewardId: 100,
    reversedStampId: 10,
    originalProgramVersion: 1,
  });
});

test("updates the reward before recording its audit", async () => {
  const db = createMockTransaction();

  await revoke(db.tx);

  assert.ok(db.calls.indexOf("UPDATE_REWARD") >= 0);

  assert.ok(
    db.calls.indexOf("CREATE_AUDIT") > db.calls.indexOf("UPDATE_REWARD"),
  );
});

// Input validation.

test("rejects invalid revocation identities before querying", async () => {
  const db = createMockTransaction();

  for (const changes of [
    { memberId: 0 },
    { rewardId: -1 },
    { reversedStampId: 1.5 },
    { rewardId: 2_147_483_648 },
  ]) {
    await assert.rejects(
      () => revoke(db.tx, changes),
      /LOYALTY_INVALID_REWARD_REVOCATION_IDENTITY/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid staff actor identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => revoke(db.tx, { actorUserId: 0 }),
    /LOYALTY_INVALID_ACTOR_ID/,
  );

  assert.equal(db.calls.length, 0);
});

test("rejects invalid program versions", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => revoke(db.tx, { programVersion: 0 }),
    /LOYALTY_INVALID_PROGRAM_VERSION/,
  );

  assert.equal(db.calls.length, 0);
});

test("rejects empty or excessively long reasons", async () => {
  const db = createMockTransaction();

  for (const reason of ["", "   ", "x".repeat(501)]) {
    await assert.rejects(
      () => revoke(db.tx, { reason }),
      /LOYALTY_INVALID_REWARD_REVOCATION_REASON/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid revocation timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      revoke(db.tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_REWARD_REVOCATION_TIMESTAMP/,
  );

  assert.equal(db.calls.length, 0);
});

// Stored reward integrity.

test("rejects invalid original reward terms", async () => {
  for (const changes of [
    { discountPercent: 0 },
    { maximumDiscount: 0 },
    { minimumPurchase: -1 },
    { protectTechnicianCommissions: false },
    { programVersion: 0 },
  ]) {
    const db = createMockTransaction({
      rewards: [createReward(changes)],
    });

    await assert.rejects(() => revoke(db.tx), /LOYALTY_INVALID_REWARD_TERMS/);

    assert.ok(!db.calls.includes("UPDATE_REWARD"));
  }
});

test("rejects inconsistent available reward lifecycle fields", async () => {
  for (const changes of [
    { redeemedAt: now },
    { expiredAt: now },
    { revokedAt: now },
  ]) {
    const db = createMockTransaction({
      rewards: [createReward(changes)],
    });

    await assert.rejects(
      () => revoke(db.tx),
      /LOYALTY_INCONSISTENT_AVAILABLE_REWARD/,
    );
  }
});

test("rejects inconsistent revoked reward records", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "REVOKED",
        revokedAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_INCONSISTENT_REVOKED_REWARD/,
  );
});

test("rejects inconsistent redeemed reward records", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "REDEEMED",
        redeemedAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_INCONSISTENT_REDEEMED_REWARD/,
  );
});

test("rejects inconsistent expired reward records", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "EXPIRED",
        expiredAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_INCONSISTENT_EXPIRED_REWARD/,
  );
});

test("rejects future reward lifecycle timestamps", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "REVOKED",
        revokedAt: new Date(now.getTime() + 1000),
      }),
    ],
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_INCONSISTENT_REWARD_TIMESTAMPS/,
  );
});

// Database failure propagation.

test("propagates required database read failures", async () => {
  for (const name of [
    "FIND_REWARD",
    "FIND_STAMP",
    "FIND_REDEMPTIONS",
    "FIND_AUDIT",
  ]) {
    const db = createMockTransaction({
      failRead: name,
    });

    await assert.rejects(
      () => revoke(db.tx),
      new RegExp(`Simulated read failure: ${name}`),
    );
  }
});

test("propagates reward update failures", async () => {
  const db = createMockTransaction({
    failUpdate: true,
  });

  await assert.rejects(
    () => revoke(db.tx),
    /Simulated reward revocation update failure/,
  );

  assert.equal(db.audits.length, 0);
});

test("rejects conditional reward update conflicts", async () => {
  const db = createMockTransaction({
    updateConflict: true,
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_REWARD_REVOCATION_CONFLICT/,
  );

  assert.equal(db.rewards[0].status, "AVAILABLE");
  assert.equal(db.audits.length, 0);
});

test("verifies the final persisted revocation state", async () => {
  const db = createMockTransaction({
    skipUpdate: true,
  });

  await assert.rejects(
    () => revoke(db.tx),
    /LOYALTY_REWARD_REVOCATION_VERIFICATION_FAILED/,
  );

  assert.equal(db.audits.length, 0);
});

test("propagates audit failures to the surrounding transaction", async () => {
  const db = createMockTransaction({
    failAuditWrite: true,
  });

  await assert.rejects(
    () => revoke(db.tx),
    /Simulated reward revocation audit failure/,
  );

  assert.ok(db.calls.includes("UPDATE_REWARD"));
  assert.ok(db.calls.includes("CREATE_AUDIT"));
  assert.equal(db.audits.length, 0);
});

test("does not mutate the supplied revocation input", async () => {
  const db = createMockTransaction();

  const input = structuredClone(validInput);
  const before = structuredClone(input);

  await revokeLoyaltyEarnedReward(db.tx, input);

  assert.deepEqual(input, before);
});
