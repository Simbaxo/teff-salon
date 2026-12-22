import assert from "node:assert/strict";

import type { LoyaltyPendingReview } from "../src/lib/loyalty/review-restrictions";
import { test } from "node:test";

import {
  Prisma,
  type LoyaltyStamp,
  type LoyaltyReward,
  type LoyaltyQualifyingVisit,
  type LoyaltyAuditLog,
  type LoyaltyRedemption,
} from "../src/generated/prisma/client";

import { LOYALTY_DEFAULTS } from "../src/lib/loyalty/constants";

import type { LoyaltyProgramConfig } from "../src/lib/loyalty/types";

import {
  recoverLoyaltyRewardStamps,
  getLoyaltyStampRecoveryAuditKey,
  type LoyaltyStampRecoveryInput,
} from "../src/lib/loyalty/stamp-recovery";

import { prepareLoyaltyMilestoneReward } from "../src/lib/loyalty/reward-issuance";

import { validatePreparedLoyaltyReward } from "../src/lib/loyalty/reward-repository";

import type { LoyaltyMemberRecord } from "../src/lib/loyalty/types";

const now = new Date("2026-11-25T15:00:00.000Z");
const issuedAt = new Date("2026-11-20T15:00:00.000Z");

const program = {
  ...LOYALTY_DEFAULTS,

  id: 1,
  name: "TEFF Rewards",
  status: "ACTIVE",

  version: 1,


  launchedAt: new Date("2026-11-01T15:00:00.000Z"),
  pausedAt: null,

  createdAt: issuedAt,
  updatedAt: issuedAt,
} as LoyaltyProgramConfig;

function createReward(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
  return {
    id: 100,
    memberId: 1,

    type: "VISIT_MILESTONE",
    status: "REVOKED",

    discountPercent: 20,
    maximumDiscount: 40000,
    minimumPurchase: 60000,
    protectTechnicianCommissions: true,

    programVersion: 1,
    requiredStamps: 5,

    earnedAt: issuedAt,
    issuedAt,

    expiresAt: new Date("2027-01-19T15:00:00.000Z"),
    validityDays: 60,

    redeemedAt: null,
    expiredAt: null,
    revokedAt: now,

    reason: "Qualifying purchase refunded",

    idempotencyKey: "loyalty-milestone:1:1-2-3-4-5",

    createdAt: issuedAt,
    updatedAt: now,

    ...changes,
  };
}

function createStamp(
  id: number,
  changes: Partial<LoyaltyStamp> = {},
): LoyaltyStamp {
  const date = new Date(Date.UTC(2026, 10, 10 + id, 15));

  return {
    id,
    memberId: 1,
    saleId: 500 + id,
    rewardId: 100,

    status: "CONSUMED",
    source: "CHECKOUT",

    visitDate: date.toISOString().slice(0, 10),

    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,

    earnedAt: date,
    issuedAt: date,

    consumedAt: issuedAt,
    expiredAt: null,
    reversedAt: null,

    reason: null,

    idempotencyKey: `loyalty-stamp:checkout:1:${500 + id}`,

    createdAt: date,
    updatedAt: issuedAt,

    ...changes,
  };
}

function createStamps(): LoyaltyStamp[] {
  return [
    createStamp(1),
    createStamp(2),
    createStamp(3),
    createStamp(4),

    createStamp(5, {
      status: "REVERSED",
      reversedAt: now,
      reason: "Full refund",
    }),
  ];
}

function createVisit(
  stamp: LoyaltyStamp,
  changes: Partial<LoyaltyQualifyingVisit> = {},
): LoyaltyQualifyingVisit {
  return {
    id: stamp.id,
    memberId: stamp.memberId,
    saleId: stamp.saleId!,

    status: stamp.status === "REVERSED" ? "REVERSED" : "QUALIFIED",

    source:
      stamp.source === "HISTORICAL_IMPORT" ? "HISTORICAL_IMPORT" : "CHECKOUT",

    visitDate: stamp.visitDate,

    qualifyingAmount: stamp.qualifyingAmount,

    minimumQualifyingPurchase: stamp.minimumQualifyingPurchase,

    programVersion: stamp.programVersion,

    visitedAt: stamp.earnedAt,
    qualifiedAt: stamp.issuedAt,

    stampAwarded: true,

    reversedAt: stamp.reversedAt,

    reversalReason: stamp.status === "REVERSED" ? "Full refund" : null,

    idempotencyKey: `loyalty-visit:${stamp.memberId}:${stamp.saleId}`,

    createdAt: stamp.createdAt,
    updatedAt: stamp.updatedAt,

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
    saleId: 700,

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

    rewardExpiresAt: new Date("2027-01-19T15:00:00.000Z"),

    recordedByUserId: 7,
    redeemedAt: issuedAt,

    reversedAt: null,
    reversalReason: null,
    reviewReason: null,

    idempotencyKey: "loyalty-redemption:checkout:700",

    createdAt: issuedAt,
    updatedAt: issuedAt,

    ...changes,
  };
}

type MockOptions = {
  pendingReviews?: LoyaltyPendingReview[];
  failReviewRestrictionRead?: boolean;

  stamps?: LoyaltyStamp[];
  visits?: LoyaltyQualifyingVisit[];
  rewards?: LoyaltyReward[];
  audits?: LoyaltyAuditLog[];
  redemptions?: LoyaltyRedemption[];

  missingMember?: boolean;
  failRead?: string;

  failUpdate?: boolean;
  updateConflict?: boolean;
  skipUpdate?: boolean;

  failAuditWrite?: boolean;
  incorrectFinalCount?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const stamps = structuredClone(options.stamps ?? createStamps());

  const visits = structuredClone(
    options.visits ??
      stamps
        .filter((stamp) => stamp.memberId === 1 && stamp.saleId !== null)
        .map((stamp) => createVisit(stamp)),
  );

  const rewards = structuredClone(options.rewards ?? [createReward()]);

  const audits = structuredClone(options.audits ?? []);

  const redemptions = structuredClone(options.redemptions ?? []);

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

        if (options.missingMember || args.where.id !== 1) {
          return null;
        }

        return {
          id: 1,

          // Intentionally stale activity timestamp.
          // Recovery must use the visit ledger.
          lastQualifyingVisitAt: now,
        };
      },
    },

    loyaltyReviewCase: {
      findMany: async (args: {
        where: {
          OR?: {
            memberId?: number;
            saleId?: number;
          }[];

          saleId?: {
            in: number[];
          };
        };
      }) => {
        calls.push(
          args.where.saleId
            ? "FIND_HISTORICAL_REVIEW_RESTRICTIONS"
            : "FIND_REVIEW_RESTRICTIONS"
        );

        if (options.failReviewRestrictionRead) {
          throw new Error(
            "Simulated review restriction lookup failure"
          );
        }

        return structuredClone(
          (options.pendingReviews ?? []).filter(
            (review) => {
              if (args.where.saleId) {
                return args.where.saleId.in.includes(
                  review.saleId
                );
              }

              return args.where.OR?.some(
                (condition) =>
                  (
                    condition.memberId !== undefined &&
                    review.memberId === condition.memberId
                  ) ||
                  (
                    condition.saleId !== undefined &&
                    review.saleId === condition.saleId
                  )
              ) ?? false;
            }
          )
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
      findMany: async (args: {
        where: {
          rewardId: number;
          status: {
            in: string[];
          };
        };

        take?: number;
      }) => {
        recordRead("FIND_REDEMPTIONS");

        return structuredClone(
          redemptions
            .filter(
              (redemption) =>
                redemption.rewardId === args.where.rewardId &&
                args.where.status.in.includes(redemption.status),
            )
            .sort((a, b) => a.id - b.id)
            .slice(0, args.take ?? redemptions.length),
        );
      },
    },

    loyaltyQualifyingVisit: {
      findFirst: async (args: {
        where: {
          memberId: number;
          status: string;
        };
      }) => {
        recordRead("FIND_LATEST_VISIT");

        const records = visits
          .filter(
            (visit) =>
              visit.memberId === args.where.memberId &&
              visit.status === args.where.status,
          )
          .sort(
            (a, b) =>
              b.visitedAt.getTime() - a.visitedAt.getTime() || b.id - a.id,
          );

        return structuredClone(records[0] ?? null);
      },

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
      findMany: async (args: {
        where: {
          rewardId: number;
        };
      }) => {
        recordRead("FIND_STAMPS");

        return structuredClone(
          stamps
            .filter((stamp) => stamp.rewardId === args.where.rewardId)
            .sort((a, b) => a.id - b.id),
        );
      },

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

      updateMany: async (args: {
        where: {
          id: number;
          memberId: number;
          rewardId: number;

          status: string;

          consumedAt: Date;
          expiredAt: null;
          reversedAt: null;
        };

        data: Partial<LoyaltyStamp>;
      }) => {
        calls.push("UPDATE_STAMP");

        if (options.failUpdate) {
          throw new Error("Simulated stamp recovery update failure");
        }

        if (options.updateConflict) {
          return { count: 0 };
        }

        const where = args.where;

        const records = stamps.filter(
          (stamp) =>
            stamp.id === where.id &&
            stamp.memberId === where.memberId &&
            stamp.rewardId === where.rewardId &&
            stamp.status === where.status &&
            stamp.consumedAt?.getTime() === where.consumedAt.getTime() &&
            stamp.expiredAt === where.expiredAt &&
            stamp.reversedAt === where.reversedAt,
        );

        if (!options.skipUpdate) {
          for (const stamp of records) {
            Object.assign(stamp, args.data, {
              updatedAt: now,
            });
          }
        }

        return {
          count: records.length,
        };
      },

      count: async (args: {
        where: {
          rewardId: number;
          memberId: number;
          status: string;
        };
      }) => {
        recordRead("COUNT_STAMPS");

        if (options.incorrectFinalCount) {
          return 1;
        }

        return stamps.filter(
          (stamp) =>
            stamp.rewardId === args.where.rewardId &&
            stamp.memberId === args.where.memberId &&
            stamp.status === args.where.status,
        ).length;
      },
    },

    loyaltyAuditLog: {
      findMany: async (args: {
        where: {
          memberId: number;
          action: string;

          idempotencyKey: {
            startsWith: string;
          };
        };
      }) => {
        recordRead("FIND_RECOVERY_AUDITS");

        return structuredClone(
          audits.filter(
            (audit) =>
              audit.memberId === args.where.memberId &&
              audit.action === args.where.action &&
              audit.idempotencyKey.startsWith(
                args.where.idempotencyKey.startsWith,
              ),
          ),
        );
      },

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
          throw new Error("Simulated stamp recovery audit failure");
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
    stamps,
    visits,
    rewards,
    audits,
    redemptions,
  };
}

const validInput: LoyaltyStampRecoveryInput = {
  program,
  memberId: 1,
  rewardId: 100,

  reason: "Reward revoked after refund",
  actorUserId: 7,

  now,
};

function recover(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyStampRecoveryInput> = {},
) {
  return recoverLoyaltyRewardStamps(tx, {
    ...validInput,
    ...changes,
  });
}

// Successful stamp recovery.

test("recovers four valid stamps from a revoked reward", async () => {
  const db = createMockTransaction();

  const result = await recover(db.tx);

  assert.equal(result.status, "RECOVERED");
  assert.equal(result.recoveredCount, 4);

  assert.deepEqual(result.recoveredStampIds, [1, 2, 3, 4]);

  assert.deepEqual(result.reversedStampIds, [5]);
});

test("returns recovered stamps to available status", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  assert.equal(
    db.stamps.filter((stamp) => stamp.status === "AVAILABLE").length,
    4,
  );

  for (const stamp of db.stamps.slice(0, 4)) {
    assert.equal(stamp.rewardId, null);
    assert.equal(stamp.consumedAt, null);
    assert.equal(stamp.expiredAt, null);
    assert.equal(stamp.reversedAt, null);
  }
});

test("never recovers an invalidated stamp", async () => {
  const db = createMockTransaction();

  const original = structuredClone(db.stamps[4]);

  await recover(db.tx);

  assert.deepEqual(db.stamps[4], original);
  assert.equal(db.stamps[4].status, "REVERSED");
  assert.equal(db.stamps[4].rewardId, 100);
});

test("preserves original financial snapshots and issuance dates", async () => {
  const db = createMockTransaction();

  const original = structuredClone(db.stamps[0]);

  await recover(db.tx);

  assert.deepEqual(db.stamps[0], {
    ...original,

    status: "AVAILABLE",
    rewardId: null,
    consumedAt: null,
    reason: null,

    updatedAt: now,
  });
});

test("recovers original stamps without creating replacements", async () => {
  const db = createMockTransaction();

  const originalIds = db.stamps.map((stamp) => stamp.id);

  await recover(db.tx);

  assert.equal(db.stamps.length, 5);

  assert.deepEqual(
    db.stamps.map((stamp) => stamp.id),
    originalIds,
  );
});

test("leaves the original reward permanently revoked", async () => {
  const db = createMockTransaction();

  const original = structuredClone(db.rewards[0]);

  await recover(db.tx);

  assert.deepEqual(db.rewards[0], original);
  assert.equal(db.rewards[0].status, "REVOKED");
});

test("supports multiple invalidated stamps", async () => {
  const stamps = createStamps();

  stamps[3] = createStamp(4, {
    status: "REVERSED",
    reversedAt: now,
    reason: "Full refund",
  });

  const db = createMockTransaction({ stamps });

  const result = await recover(db.tx);

  assert.equal(result.recoveredCount, 3);

  assert.deepEqual(result.recoveredStampIds, [1, 2, 3]);

  assert.deepEqual(result.reversedStampIds, [4, 5]);
});

test("does not modify stamps linked to another reward", async () => {
  const other = createStamp(6, {
    rewardId: 200,
  });

  const db = createMockTransaction({
    stamps: [...createStamps(), other],
  });

  await recover(db.tx);

  assert.deepEqual(db.stamps[5], other);
});

test("does not modify another member's unrelated stamps", async () => {
  const other = createStamp(6, {
    memberId: 2,
    rewardId: 200,
  });

  const db = createMockTransaction({
    stamps: [...createStamps(), other],
  });

  await recover(db.tx);

  assert.deepEqual(db.stamps[5], other);
});

// Inactivity safeguards.

test("uses the latest remaining qualifying visit", async () => {
  const db = createMockTransaction();

  const result = await recover(db.tx);

  assert.deepEqual(
    result.lastQualifyingVisitAt,
    new Date("2026-11-14T15:00:00.000Z"),
  );
});

test("does not reset inactivity during recovery", async () => {
  const db = createMockTransaction();

  const result = await recover(db.tx);

  assert.deepEqual(result.expirationAt, new Date("2027-11-14T15:00:00.000Z"));
});

test("uses the configured inactivity period", async () => {
  const db = createMockTransaction();

  const result = await recover(db.tx, {
    program: {
      ...program,
      stampInactivityDays: 30,
    },
  });

  assert.deepEqual(result.expirationAt, new Date("2026-12-14T15:00:00.000Z"));

  assert.equal(result.status, "RECOVERED");
});

test("expires recovered stamps when inactivity deadline has passed", async () => {
  const db = createMockTransaction();

  const result = await recover(db.tx, {
    program: {
      ...program,
      stampInactivityDays: 5,
    },
  });

  assert.equal(result.status, "EXPIRED");
  assert.equal(result.recoveredCount, 0);
  assert.equal(result.expiredCount, 4);

  assert.deepEqual(result.expiredStampIds, [1, 2, 3, 4]);
});

test("expires recovered stamps at the exact inactivity boundary", async () => {
  const db = createMockTransaction();

  const result = await recover(db.tx, {
    program: {
      ...program,
      stampInactivityDays: 11,
    },
  });

  assert.equal(result.status, "EXPIRED");

  assert.deepEqual(result.expirationAt, now);
});

test("preserves available recovery immediately before inactivity deadline", async () => {
  const db = createMockTransaction();

  const result = await recover(db.tx, {
    program: {
      ...program,
      stampInactivityDays: 12,
    },

    now: new Date("2026-11-26T14:59:59.999Z"),
  });

  assert.equal(result.status, "RECOVERED");
  assert.equal(result.recoveredCount, 4);
});

test("records the original inactivity deadline on expired recovered stamps", async () => {
  const db = createMockTransaction();

  await recover(db.tx, {
    program: {
      ...program,
      stampInactivityDays: 5,
    },
  });

  for (const stamp of db.stamps.slice(0, 4)) {
    assert.equal(stamp.status, "EXPIRED");

    assert.deepEqual(stamp.expiredAt, new Date("2026-11-19T15:00:00.000Z"));

    assert.equal(stamp.reason, "INACTIVITY_EXPIRATION");

    assert.equal(stamp.rewardId, null);
    assert.equal(stamp.consumedAt, null);
  }
});

test("qualifying visits without stamps can extend the inactivity deadline", async () => {
  const stamps = createStamps();

  const laterVisit = createVisit(createStamp(6), {
    stampAwarded: false,
  });

  const db = createMockTransaction({
    stamps,

    visits: [...stamps.map((stamp) => createVisit(stamp)), laterVisit],
  });

  const result = await recover(db.tx);

  assert.deepEqual(result.lastQualifyingVisitAt, laterVisit.visitedAt);
});

// Audit history.

test("generates a deterministic recovery audit key", () => {
  assert.equal(
    getLoyaltyStampRecoveryAuditKey(100, 1),
    "loyalty-audit:stamp-recovered:100:1",
  );
});

test("rejects invalid recovery audit identifiers", () => {
  for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => getLoyaltyStampRecoveryAuditKey(id, 1),
      /LOYALTY_INVALID_STAMP_RECOVERY_IDENTITY/,
    );

    assert.throws(
      () => getLoyaltyStampRecoveryAuditKey(100, id),
      /LOYALTY_INVALID_STAMP_RECOVERY_IDENTITY/,
    );
  }
});

test("creates one immutable audit per recovered stamp", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  assert.equal(db.audits.length, 4);

  for (const audit of db.audits) {
    assert.equal(audit.action, "STAMP_RECOVERED");
    assert.equal(audit.entityType, "LoyaltyStamp");
    assert.equal(audit.memberId, 1);
    assert.equal(audit.actorUserId, 7);
  }
});

test("preserves original consumption history in recovery audits", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  assert.deepEqual(db.audits[0].previousState, {
    status: "CONSUMED",
    rewardId: 100,
    consumedAt: issuedAt.toISOString(),
  });

  assert.deepEqual(db.audits[0].newState, {
    status: "AVAILABLE",
    rewardId: null,
    consumedAt: null,
    expiredAt: null,
  });
});

test("records expiration when recovered stamps are no longer valid", async () => {
  const db = createMockTransaction();

  await recover(db.tx, {
    program: {
      ...program,
      stampInactivityDays: 5,
    },
  });

  assert.deepEqual(db.audits[0].newState, {
    status: "EXPIRED",
    rewardId: null,
    consumedAt: null,
    expiredAt: "2026-11-19T15:00:00.000Z",
  });
});

test("preserves original and current configuration revisions", async () => {
  const db = createMockTransaction();

  await recover(db.tx, {
    program: {
      ...program,
      version: 2,
    },
  });

  assert.equal(db.audits[0].programVersion, 2);
  assert.equal(db.stamps[0].programVersion, 1);

  assert.deepEqual(db.audits[0].metadata, {
    revokedRewardId: 100,
    originalProgramVersion: 1,
    recoveredAt: now.toISOString(),
    inactivityExpired: false,
  });
});

test("uses separate audit identifiers for each recovered stamp", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  assert.equal(new Set(db.audits.map((audit) => audit.idempotencyKey)).size, 4);
});

// Duplicate recovery protection.

test("repeated recovery does not duplicate available balances", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  const before = structuredClone(db.stamps);

  const result = await recover(db.tx);

  assert.equal(result.status, "ALREADY_PROCESSED");
  assert.equal(result.recoveredCount, 0);

  assert.deepEqual(db.stamps, before);
  assert.equal(db.audits.length, 4);
});

test("repeated expired recovery does not duplicate expiration history", async () => {
  const db = createMockTransaction();

  const changes = {
    program: {
      ...program,
      stampInactivityDays: 5,
    },
  };

  await recover(db.tx, changes);

  const before = structuredClone(db.stamps);

  const result = await recover(db.tx, changes);

  assert.equal(result.status, "ALREADY_PROCESSED");
  assert.deepEqual(db.stamps, before);

  assert.equal(db.audits.length, 4);
});

test("repeated recovery does not detach stamps reused by another reward", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  Object.assign(db.stamps[0], {
    status: "CONSUMED",
    rewardId: 200,
    consumedAt: now,
  });

  const before = structuredClone(db.stamps);

  const result = await recover(db.tx);

  assert.equal(result.status, "ALREADY_PROCESSED");

  assert.deepEqual(db.stamps, before);
  assert.equal(db.stamps[0].rewardId, 200);
});

test("rejects incomplete prior recovery history", async () => {
  const original = createMockTransaction();

  await recover(original.tx);

  const db = createMockTransaction({
    stamps: original.stamps,
    audits: original.audits.slice(0, 3),
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_COUNT_MISMATCH/,
  );
});

// Reward and membership validation.

test("rejects missing memberships", async () => {
  const db = createMockTransaction({
    missingMember: true,
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_MEMBER_NOT_FOUND/,
  );
});

test("rejects missing rewards", async () => {
  const db = createMockTransaction({
    rewards: [],
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_REWARD_NOT_FOUND/,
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
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_REWARD_NOT_FOUND/,
  );
});

test("rejects rewards that are not milestone rewards", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        type: "WELCOME",
        requiredStamps: 0,
      }),
    ],
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_INVALID_STAMP_RECOVERY_REWARD/,
  );
});

test("rejects rewards that have not been revoked", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "AVAILABLE",
        revokedAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_REWARD_NOT_ELIGIBLE_FOR_STAMP_RECOVERY/,
  );
});

test("rejects revoked rewards with effective redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [createRedemption()],
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_EFFECTIVE_REDEMPTION/,
  );
});

test("allows recovery after previous redemptions have been reversed", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],
  });

  const result = await recover(db.tx);

  assert.equal(result.recoveredCount, 4);
});

// Stamp and visit integrity.

test("rejects revoked rewards without invalidated stamps", async () => {
  const db = createMockTransaction({
    stamps: [1, 2, 3, 4, 5].map((id) => createStamp(id)),
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_MISSING_REVERSED_STAMP/,
  );
});

test("rejects incorrect original reward stamp counts", async () => {
  const db = createMockTransaction({
    stamps: createStamps().slice(1),
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_COUNT_MISMATCH/,
  );
});

test("rejects foreign stamps linked to the revoked reward", async () => {
  const stamps = createStamps();

  stamps[0].memberId = 2;

  const db = createMockTransaction({ stamps });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_OWNERSHIP_MISMATCH/,
  );
});

test("rejects stamps missing their original consumption history", async () => {
  const stamps = createStamps();

  stamps[0].consumedAt = null;

  const db = createMockTransaction({ stamps });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_INVALID_STAMP_RECOVERY_HISTORY/,
  );
});

test("rejects stamps missing qualifying visit history", async () => {
  const stamps = createStamps();

  const db = createMockTransaction({
    stamps,

    visits: stamps.slice(1).map((stamp) => createVisit(stamp)),
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_VISIT_MISMATCH/,
  );

  assert.ok(!db.calls.includes("UPDATE_STAMP"));
});

test("rejects consumed stamps with reversed qualifying visits", async () => {
  const stamps = createStamps();

  const visits = stamps.map((stamp) => createVisit(stamp));

  Object.assign(visits[0], {
    status: "REVERSED",
    reversedAt: now,
    reversalReason: "Full refund",
  });

  const db = createMockTransaction({
    stamps,
    visits,
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_VISIT_MISMATCH/,
  );
});

test("rejects inconsistent qualifying financial snapshots", async () => {
  const stamps = createStamps();

  const visits = stamps.map((stamp) => createVisit(stamp));

  visits[0].qualifyingAmount = 90000;

  const db = createMockTransaction({
    stamps,
    visits,
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_VISIT_MISMATCH/,
  );
});

test("requires administrative review for manual stamp recovery", async () => {
  const stamps = createStamps();

  stamps[0].source = "MANUAL_ADJUSTMENT";

  const db = createMockTransaction({ stamps });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_MANUAL_STAMP_RECOVERY_REQUIRES_REVIEW/,
  );

  assert.ok(!db.calls.includes("UPDATE_STAMP"));
});

test("validates all candidate stamps before updating any balance", async () => {
  const stamps = createStamps();

  const visits = stamps.map((stamp) => createVisit(stamp));

  visits[3].programVersion = 2;

  const db = createMockTransaction({
    stamps,
    visits,
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_VISIT_MISMATCH/,
  );

  assert.ok(!db.calls.includes("UPDATE_STAMP"));

  assert.equal(db.audits.length, 0);
});

// Input validation.

test("rejects invalid recovery identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const changes of [
    { memberId: 0 },
    { rewardId: -1 },
    { rewardId: 1.5 },
    { memberId: 2_147_483_648 },
  ]) {
    await assert.rejects(
      () => recover(db.tx, changes),
      /LOYALTY_INVALID_STAMP_RECOVERY_IDENTITY/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid staff identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => recover(db.tx, { actorUserId: 0 }),
    /LOYALTY_INVALID_ACTOR_ID/,
  );

  assert.equal(db.calls.length, 0);
});

test("rejects invalid program configuration", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      recover(db.tx, {
        program: {
          ...program,
          stampInactivityDays: 0,
        },
      }),
    /LOYALTY_INVALID_PROGRAM_CONFIGURATION/,
  );
});

test("rejects invalid recovery timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      recover(db.tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_STAMP_RECOVERY_TIMESTAMP/,
  );
});

test("rejects empty or excessively long recovery reasons", async () => {
  const db = createMockTransaction();

  for (const reason of ["", "   ", "x".repeat(501)]) {
    await assert.rejects(
      () => recover(db.tx, { reason }),
      /LOYALTY_INVALID_STAMP_RECOVERY_REASON/,
    );
  }

  assert.equal(db.calls.length, 0);
});

// Database failure propagation.

test("propagates all required database read failures", async () => {
  for (const name of [
    "FIND_MEMBER",
    "FIND_REWARD",
    "FIND_REDEMPTIONS",
    "FIND_LATEST_VISIT",
    "FIND_STAMPS",
    "FIND_RECOVERY_AUDITS",
    "FIND_VISIT",
    "FIND_STAMP",
    "FIND_AUDIT",
    "COUNT_STAMPS",
  ]) {
    const db = createMockTransaction({
      failRead: name,
    });

    await assert.rejects(
      () => recover(db.tx),
      new RegExp(`Simulated read failure: ${name}`),
    );
  }
});

test("propagates stamp recovery update failures", async () => {
  const db = createMockTransaction({
    failUpdate: true,
  });

  await assert.rejects(
    () => recover(db.tx),
    /Simulated stamp recovery update failure/,
  );

  assert.equal(db.audits.length, 0);
});

test("rejects conditional recovery conflicts", async () => {
  const db = createMockTransaction({
    updateConflict: true,
  });

  await assert.rejects(() => recover(db.tx), /LOYALTY_STAMP_RECOVERY_CONFLICT/);

  assert.equal(db.audits.length, 0);
});

test("verifies the final persisted stamp recovery", async () => {
  const db = createMockTransaction({
    skipUpdate: true,
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_VERIFICATION_FAILED/,
  );
});

test("propagates recovery audit failures to the surrounding transaction", async () => {
  const db = createMockTransaction({
    failAuditWrite: true,
  });

  await assert.rejects(
    () => recover(db.tx),
    /Simulated stamp recovery audit failure/,
  );

  assert.ok(db.calls.includes("UPDATE_STAMP"));
  assert.ok(db.calls.includes("CREATE_AUDIT"));
});

test("rejects incomplete recovery after updating the selected stamps", async () => {
  const db = createMockTransaction({
    incorrectFinalCount: true,
  });

  await assert.rejects(
    () => recover(db.tx),
    /LOYALTY_STAMP_RECOVERY_INCOMPLETE/,
  );
});

test("does not mutate the supplied recovery input", async () => {
  const db = createMockTransaction();

  const input = structuredClone(validInput);
  const before = structuredClone(input);

  await recoverLoyaltyRewardStamps(db.tx, input);

  assert.deepEqual(input, before);
});

// Recovered stamp reuse in subsequent milestone rewards.

function createRecoveryMember(
  changes: Partial<LoyaltyMemberRecord> = {},
): LoyaltyMemberRecord {
  const enrolledAt = new Date("2026-11-01T15:00:00.000Z");

  return {
    id: 1,
    customerId: 10,

    status: "ACTIVE",

    verifiedPhone: "+573001234567",
    phoneVerifiedAt: enrolledAt,

    enrolledAt,

    enrollmentSource: null,
    enrollmentSourceConsentVersion: null,
    enrollmentSourceConsentAt: null,
    lastQualifyingVisitAt: now,

    termsAcceptedAt: enrolledAt,
    termsVersion: "1",

    privacyPolicyAcceptedAt: enrolledAt,
    privacyPolicyVersion: "1",

    whatsappConsent: false,
    whatsappConsentUpdatedAt: null,
    appointmentWhatsappPreferencePhone: null,
    appointmentWhatsappConsentAt: null,

    suspendedAt: null,
    suspensionReason: null,

    createdAt: enrolledAt,
    updatedAt: now,

    ...changes,
  };
}

function createNewAvailableStamp(
  changes: Partial<LoyaltyStamp> = {},
): LoyaltyStamp {
  return createStamp(6, {
    status: "AVAILABLE",

    rewardId: null,
    consumedAt: null,
    expiredAt: null,
    reversedAt: null,

    earnedAt: now,
    issuedAt: now,

    visitDate: "2026-11-25",

    createdAt: now,
    updatedAt: now,

    reason: null,

    ...changes,
  });
}

test("four recovered stamps do not independently unlock a reward", async () => {
  const db = createMockTransaction();

  const recovery = await recover(db.tx);

  assert.equal(recovery.recoveredCount, 4);

  const result = prepareLoyaltyMilestoneReward({
    program,

    member: createRecoveryMember({
      lastQualifyingVisitAt: recovery.lastQualifyingVisitAt,
    }),

    stamps: db.stamps,

    now,
  });

  assert.equal(result.success, false);

  if (result.success) {
    assert.fail("Unexpected milestone reward");
  }

  assert.equal(result.reason, "INSUFFICIENT_STAMPS");
});

test("four recovered stamps and one new stamp unlock another reward", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  const result = prepareLoyaltyMilestoneReward({
    program,

    member: createRecoveryMember(),

    stamps: [...db.stamps, createNewAvailableStamp()],

    now,
  });

  if (!result.success) {
    assert.fail(result.message);
  }

  assert.equal(result.success, true);

  assert.deepEqual(result.data.stampIds, [1, 2, 3, 4, 6]);

  assert.equal(result.data.requiredStamps, 5);
  assert.equal(result.data.type, "VISIT_MILESTONE");
  assert.equal(result.data.status, "AVAILABLE");
});

test("replacement rewards use a different deterministic identifier", async () => {
  const db = createMockTransaction();

  const originalKey = db.rewards[0].idempotencyKey;

  await recover(db.tx);

  const result = prepareLoyaltyMilestoneReward({
    program,

    member: createRecoveryMember(),

    stamps: [...db.stamps, createNewAvailableStamp()],

    now,
  });

  if (!result.success) {
    assert.fail(result.message);
  }

  assert.equal(originalKey, "loyalty-milestone:1:1-2-3-4-5");

  assert.equal(result.data.idempotencyKey, "loyalty-milestone:1:1-2-3-4-6");

  assert.notEqual(result.data.idempotencyKey, originalKey);

  assert.doesNotThrow(() => validatePreparedLoyaltyReward(result.data));
});

test("replacement reward excludes the permanently reversed stamp", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  const result = prepareLoyaltyMilestoneReward({
    program,

    member: createRecoveryMember(),

    stamps: [...db.stamps, createNewAvailableStamp()],

    now,
  });

  if (!result.success) {
    assert.fail(result.message);
  }

  assert.ok(!result.data.stampIds.includes(5));

  assert.equal(db.stamps[4].status, "REVERSED");
  assert.equal(db.stamps[4].rewardId, 100);
});

test("replacement rewards preserve the milestone commission policy", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  const result = prepareLoyaltyMilestoneReward({
    program,

    member: createRecoveryMember(),

    stamps: [...db.stamps, createNewAvailableStamp()],

    now,
  });

  if (!result.success) {
    assert.fail(result.message);
  }

  assert.equal(result.data.discountPercent, 20);

  assert.equal(result.data.maximumDiscount, 40000);

  assert.equal(result.data.minimumPurchase, 60000);

  assert.equal(result.data.protectTechnicianCommissions, true);
});

test("replacement rewards receive their own validity period", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  const result = prepareLoyaltyMilestoneReward({
    program,

    member: createRecoveryMember(),

    stamps: [...db.stamps, createNewAvailableStamp()],

    now,
  });

  if (!result.success) {
    assert.fail(result.message);
  }

  assert.deepEqual(result.data.earnedAt, now);
  assert.deepEqual(result.data.issuedAt, now);

  assert.deepEqual(result.data.expiresAt, new Date("2027-01-24T15:00:00.000Z"));

  assert.deepEqual(
    db.rewards[0].expiresAt,
    new Date("2027-01-19T15:00:00.000Z"),
  );
});

test("replacement reward preparation does not reactivate the revoked reward", async () => {
  const db = createMockTransaction();

  const originalReward = structuredClone(db.rewards[0]);

  await recover(db.tx);

  const result = prepareLoyaltyMilestoneReward({
    program,

    member: createRecoveryMember(),

    stamps: [...db.stamps, createNewAvailableStamp()],

    now,
  });

  assert.equal(result.success, true);

  assert.deepEqual(db.rewards[0], originalReward);

  assert.equal(db.rewards[0].status, "REVOKED");
});

test("expired recovered stamps cannot contribute to replacement rewards", async () => {
  const db = createMockTransaction();

  const recovery = await recover(db.tx, {
    program: {
      ...program,
      stampInactivityDays: 5,
    },
  });

  assert.equal(recovery.expiredCount, 4);

  const result = prepareLoyaltyMilestoneReward({
    program,

    member: createRecoveryMember(),

    stamps: [...db.stamps, createNewAvailableStamp()],

    now,
  });

  assert.equal(result.success, false);

  if (result.success) {
    assert.fail("Unexpected milestone reward");
  }

  assert.equal(result.reason, "INSUFFICIENT_STAMPS");
});

test("paused programs cannot issue replacement milestone rewards", async () => {
  const db = createMockTransaction();

  await recover(db.tx);

  const result = prepareLoyaltyMilestoneReward({
    program: {
      ...program,
      status: "PAUSED",
      pausedAt: now,
    },

    member: createRecoveryMember(),

    stamps: [...db.stamps, createNewAvailableStamp()],

    now,
  });

  assert.equal(result.success, false);
});

test("all invalidated stamps leave no recoverable balance", async () => {
  const stamps = createStamps().map(
    (stamp): LoyaltyStamp => ({
      ...stamp,

      status: "REVERSED",
      reversedAt: now,
      reason: "Full refund",
    }),
  );

  const db = createMockTransaction({
    stamps,
  });

  const result = await recover(db.tx);

  assert.equal(result.recoveredCount, 0);
  assert.equal(result.expiredCount, 0);

  assert.deepEqual(result.reversedStampIds, [1, 2, 3, 4, 5]);

  assert.equal(result.lastQualifyingVisitAt, null);

  assert.equal(result.expirationAt, null);

  assert.equal(db.audits.length, 0);

  assert.ok(!db.calls.includes("UPDATE_STAMP"));

  assert.ok(db.stamps.every((stamp) => stamp.status === "REVERSED"));
});

// Administrative restrictions during stamp recovery.

function createRecoveryReview(
  changes: Partial<LoyaltyPendingReview> = {},
): LoyaltyPendingReview {
  return {
    id: 1,
    memberId: 1,
    saleId: 900,

    rewardId: 100,
    stampId: null,
    redemptionId: null,

    type: "INCONSISTENT_ACTIVITY",

    ...changes,
  };
}

function recoverWithRestrictions(db: ReturnType<typeof createMockTransaction>) {
  return recoverLoyaltyRewardStamps(db.tx, {
    program,

    memberId: 1,
    rewardId: 100,

    reason: "Qualifying purchase refunded",

    actorUserId: 8,

    now,
  });
}

test("pending reward restrictions prevent stamp recovery", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRecoveryReview({
        type: "PARTIAL_REFUND",
        redemptionId: 20,
      }),
    ],
  });

  await assert.rejects(
    () => recoverWithRestrictions(db),
    /LOYALTY_STAMP_RECOVERY_PENDING_REVIEW/,
  );
});

test("inconsistent membership activity prevents stamp recovery", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRecoveryReview({
        rewardId: null,
      }),
    ],
  });

  await assert.rejects(
    () => recoverWithRestrictions(db),
    /LOYALTY_STAMP_RECOVERY_PENDING_REVIEW/,
  );
});

test("individually disputed recovery candidates cannot be recovered", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRecoveryReview({
        type: "MANUAL_STAMP_REVIEW",

        rewardId: null,
        stampId: 1,
      }),
    ],
  });

  await assert.rejects(
    () => recoverWithRestrictions(db),
    /LOYALTY_STAMP_RECOVERY_RESTRICTED_STAMP/,
  );
});

test("restricted final recovery candidate prevents partial recovery", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRecoveryReview({
        type: "MANUAL_STAMP_REVIEW",

        rewardId: null,
        stampId: 4,
      }),
    ],
  });

  await assert.rejects(
    () => recoverWithRestrictions(db),
    /LOYALTY_STAMP_RECOVERY_RESTRICTED_STAMP/,
  );
});

test("unrelated disputed stamps permit normal recovery", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRecoveryReview({
        type: "MANUAL_STAMP_REVIEW",

        rewardId: null,
        stampId: 999,
      }),
    ],
  });

  const result = await recoverWithRestrictions(db);

  assert.equal(result.status, "RECOVERED");
  assert.equal(result.recoveredCount, 4);
  assert.equal(result.expiredCount, 0);

  assert.deepEqual(result.recoveredStampIds, [1, 2, 3, 4]);

  assert.deepEqual(result.reversedStampIds, [5]);
});

test("unrelated reward review preserves normal stamp recovery", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRecoveryReview({
        type: "PARTIAL_REFUND",

        rewardId: 200,
        redemptionId: 30,
      }),
    ],
  });

  const result = await recoverWithRestrictions(db);

  assert.equal(result.status, "RECOVERED");
  assert.equal(result.recoveredCount, 4);
});

test("another member's unrelated review does not block recovery", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRecoveryReview({
        memberId: 2,
        rewardId: 200,
      }),
    ],
  });

  const result = await recoverWithRestrictions(db);

  assert.equal(result.status, "RECOVERED");
  assert.equal(result.recoveredCount, 4);
});

test("stamp recovery fails safely when restriction lookup fails", async () => {
  const db = createMockTransaction({
    failReviewRestrictionRead: true,
  });

  await assert.rejects(
    () => recoverWithRestrictions(db),
    /Simulated review restriction lookup failure/,
  );
});

test("completed recovery retries do not repeat restriction lookups", async () => {
  const db = createMockTransaction();

  const first = await recoverWithRestrictions(db);

  assert.equal(first.status, "RECOVERED");

  const second = await recoverWithRestrictions(db);

  assert.equal(second.status, "ALREADY_PROCESSED");
  assert.equal(second.recoveredCount, 0);

  assert.equal(
    db.calls.filter((call) => call === "FIND_REVIEW_RESTRICTIONS").length,
    1,
  );
});

// Exact original milestone stamp-set verification.

test("recovers stamps matching the exact original milestone identifier", async () => {
  const db = createMockTransaction();

  const result = await recoverWithRestrictions(db);

  assert.equal(result.status, "RECOVERED");

  assert.deepEqual(result.recoveredStampIds, [1, 2, 3, 4]);

  assert.deepEqual(result.reversedStampIds, [5]);
});

test("rejects an original reward identifier containing different stamp IDs", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        idempotencyKey: "loyalty-milestone:1:1-2-3-4-9",
      }),
    ],
  });

  await assert.rejects(
    () => recoverWithRestrictions(db),
    /LOYALTY_STAMP_RECOVERY_ORIGINAL_SET_MISMATCH/,
  );
});

test("rejects substituted stamps even when the original stamp count matches", async () => {
  const stamps = createStamps();

  stamps[0] = createStamp(9);

  const db = createMockTransaction({
    stamps,
  });

  await assert.rejects(
    () => recoverWithRestrictions(db),
    /LOYALTY_STAMP_RECOVERY_ORIGINAL_SET_MISMATCH/,
  );
});

test("rejects milestone identifiers belonging to another member", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        idempotencyKey: "loyalty-milestone:2:1-2-3-4-5",
      }),
    ],
  });

  await assert.rejects(
    () => recoverWithRestrictions(db),
    /LOYALTY_STAMP_RECOVERY_ORIGINAL_SET_MISMATCH/,
  );
});

test("rejects malformed original milestone identifiers", async () => {
  for (const idempotencyKey of [
    "",
    "invalid-reward-key",
    "loyalty-milestone:1:",
    "loyalty-milestone:1:1-2-3-4-4",
    "loyalty-milestone:1:1-2-3-4",
    "loyalty-welcome:1",
  ]) {
    const db = createMockTransaction({
      rewards: [
        createReward({
          idempotencyKey,
        }),
      ],
    });

    await assert.rejects(
      () => recoverWithRestrictions(db),
      /LOYALTY_STAMP_RECOVERY_ORIGINAL_SET_MISMATCH/,
    );
  }
});

test("original stamp-set verification is independent of input ordering", async () => {
  const stamps = createStamps().reverse();

  const db = createMockTransaction({
    stamps,
  });

  const result = await recoverWithRestrictions(db);

  assert.equal(result.status, "RECOVERED");
  assert.equal(result.recoveredCount, 4);

  assert.deepEqual(
    [...result.recoveredStampIds].sort((a, b) => a - b),
    [1, 2, 3, 4],
  );
});

test("original stamp-set verification includes permanently reversed stamps", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        idempotencyKey: "loyalty-milestone:1:1-2-3-4-6",
      }),
    ],
  });

  await assert.rejects(
    () => recoverWithRestrictions(db),
    /LOYALTY_STAMP_RECOVERY_ORIGINAL_SET_MISMATCH/,
  );
});

test("completed recovery verifies the original set using immutable recovery audits", async () => {
  const db = createMockTransaction();

  const first = await recoverWithRestrictions(db);

  assert.equal(first.status, "RECOVERED");
  assert.equal(first.recoveredCount, 4);

  const second = await recoverWithRestrictions(db);

  assert.equal(second.status, "ALREADY_PROCESSED");

  assert.equal(second.recoveredCount, 0);
  assert.equal(second.expiredCount, 0);

  assert.deepEqual(second.reversedStampIds, [5]);
});

test("repeated recovery preserves the exact original stamp identities", async () => {
  const db = createMockTransaction();

  await recoverWithRestrictions(db);

  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await recoverWithRestrictions(db);

    assert.equal(result.status, "ALREADY_PROCESSED");

    assert.deepEqual(result.recoveredStampIds, []);

    assert.deepEqual(result.reversedStampIds, [5]);
  }
});

test("all reversed stamps still require the exact original milestone identifier", async () => {
  const stamps = createStamps().map(
    (stamp): LoyaltyStamp => ({
      ...stamp,

      status: "REVERSED",
      reversedAt: now,
      reason: "Full refund",
    }),
  );

  const db = createMockTransaction({
    stamps,

    rewards: [
      createReward({
        idempotencyKey: "loyalty-milestone:1:1-2-3-4-9",
      }),
    ],
  });

  await assert.rejects(
    () => recoverWithRestrictions(db),
    /LOYALTY_STAMP_RECOVERY_ORIGINAL_SET_MISMATCH/,
  );
});
