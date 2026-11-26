import assert from "node:assert/strict";

import type { LoyaltyPendingReview } from "../src/lib/loyalty/review-restrictions";
import { test } from "node:test";

import {
  Prisma,
  type LoyaltyReward,
  type LoyaltyRedemption,
  type LoyaltyStamp,
  type LoyaltyQualifyingVisit,
  type LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  restoreLoyaltyRedeemedReward,
  getLoyaltyRewardRestorationAuditKey,
  getLoyaltyRefundExpirationAuditKey,
  type LoyaltyRewardRestorationInput,
} from "../src/lib/loyalty/reward-restoration";

const issuedAt = new Date("2026-11-10T15:00:00.000Z");
const redeemedAt = new Date("2026-11-20T15:00:00.000Z");
const reversedAt = new Date("2026-11-25T15:00:00.000Z");
const now = reversedAt;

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

    status: "REVERSED",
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

    reversedAt,
    reversalReason: "Full refund",
    reviewReason: null,

    idempotencyKey: "loyalty-redemption:checkout:500",

    createdAt: redeemedAt,
    updatedAt: reversedAt,

    ...changes,
  };
}

function createStamp(
  id: number,
  changes: Partial<LoyaltyStamp> = {},
): LoyaltyStamp {
  const date = new Date(Date.UTC(2026, 10, id + 1, 15));

  return {
    id,
    memberId: 1,
    saleId: 400 + id,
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

    idempotencyKey: `loyalty-stamp:checkout:1:${400 + id}`,

    createdAt: date,
    updatedAt: issuedAt,

    ...changes,
  };
}

function createStamps(): LoyaltyStamp[] {
  return [1, 2, 3, 4, 5].map((id) => createStamp(id));
}

function createVisit(
  stamp: LoyaltyStamp,
  changes: Partial<LoyaltyQualifyingVisit> = {},
): LoyaltyQualifyingVisit {
  return {
    id: stamp.id,
    memberId: stamp.memberId,
    saleId: stamp.saleId!,

    status: "QUALIFIED",

    source:
      stamp.source === "HISTORICAL_IMPORT" ? "HISTORICAL_IMPORT" : "CHECKOUT",

    visitDate: stamp.visitDate,

    qualifyingAmount: stamp.qualifyingAmount,

    minimumQualifyingPurchase: stamp.minimumQualifyingPurchase,

    programVersion: stamp.programVersion,

    visitedAt: stamp.earnedAt,
    qualifiedAt: stamp.issuedAt,

    stampAwarded: true,

    reversedAt: null,
    reversalReason: null,

    idempotencyKey: `loyalty-visit:${stamp.memberId}:${stamp.saleId}`,

    createdAt: stamp.createdAt,
    updatedAt: stamp.updatedAt,

    ...changes,
  };
}

function createReversalAudit(
  changes: Partial<LoyaltyAuditLog> = {},
): LoyaltyAuditLog {
  return {
    id: 1,
    programId: 1,
    memberId: 1,

    action: "REDEMPTION_REVERSED",

    actorUserId: 8,

    entityType: "LoyaltyRedemption",
    entityId: 20,

    description: "Redención reversada por reembolso total de la venta.",

    reason: "Full refund",

    previousState: {
      status: "COMPLETED",
      rewardId: 100,
      eligibleSubtotal: 100000,
      discountAmount: 20000,
      finalEligibleAmount: 80000,
      protectedCommissionBaseAmount: 20000,
      redeemedAt: redeemedAt.toISOString(),
      reversedAt: null,
    },

    newState: {
      status: "REVERSED",
      correctedEligibleAmount: 0,
      fullyRefunded: true,
      reversedAt: reversedAt.toISOString(),
      rewardWithinValidity: true,
    },

    metadata: {
      saleId: 500,
      rewardId: 100,
      rewardType: "VISIT_MILESTONE",
      originalRecordedByUserId: 7,
      originalProgramVersion: 1,
      originalRewardExpiresAt: expiresAt.toISOString(),
    },

    programVersion: 1,

    idempotencyKey: "loyalty-audit:redemption-reversed:20",

    createdAt: reversedAt,

    ...changes,
  };
}

function createWelcomeReward(): LoyaltyReward {
  return createReward({
    type: "WELCOME",

    discountPercent: 10,
    maximumDiscount: 20000,

    protectTechnicianCommissions: false,

    requiredStamps: 0,
    validityDays: 30,

    expiresAt: new Date("2026-12-10T15:00:00.000Z"),

    idempotencyKey: "loyalty-welcome:1",
  });
}

function createWelcomeRedemption(): LoyaltyRedemption {
  return createRedemption({
    discountPercent: 10,
    maximumDiscount: 20000,

    discountAmount: 10000,
    finalEligibleAmount: 90000,

    protectedCommissionBaseAmount: 0,

    rewardExpiresAt: new Date("2026-12-10T15:00:00.000Z"),
  });
}

function createWelcomeReversalAudit(): LoyaltyAuditLog {
  return createReversalAudit({
    previousState: {
      status: "COMPLETED",
      rewardId: 100,
      eligibleSubtotal: 100000,
      discountAmount: 10000,
      finalEligibleAmount: 90000,
      protectedCommissionBaseAmount: 0,
      redeemedAt: redeemedAt.toISOString(),
      reversedAt: null,
    },

    metadata: {
      saleId: 500,
      rewardId: 100,
      rewardType: "WELCOME",
      originalRecordedByUserId: 7,
      originalProgramVersion: 1,
      originalRewardExpiresAt: "2026-12-10T15:00:00.000Z",
    },
  });
}

type MockOptions = {
  pendingReviews?: LoyaltyPendingReview[];
  failReviewRestrictionRead?: boolean;

  remainingPurchaseHistory?: "NONE" | "EXISTING" | "AMBIGUOUS";

  rewards?: LoyaltyReward[];
  redemptions?: LoyaltyRedemption[];
  stamps?: LoyaltyStamp[];
  visits?: LoyaltyQualifyingVisit[];
  audits?: LoyaltyAuditLog[];

  memberStatus?: "ACTIVE" | "SUSPENDED";
  missingMember?: boolean;

  failRead?: string;
  failUpdate?: boolean;
  failAuditWrite?: boolean;

  updateConflict?: boolean;
  skipUpdate?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const rewards = structuredClone(options.rewards ?? [createReward()]);

  const redemptions = structuredClone(
    options.redemptions ?? [createRedemption()],
  );

  const stamps = structuredClone(options.stamps ?? createStamps());

  const visits = structuredClone(
    options.visits ??
      stamps
        .filter((stamp) => stamp.saleId !== null)
        .map((stamp) => createVisit(stamp)),
  );

  const audits = structuredClone(options.audits ?? [createReversalAudit()]);

  function recordRead(name: string) {
    calls.push(name);

    if (options.failRead === name) {
      throw new Error(`Simulated read failure: ${name}`);
    }
  }

  const tx = {
    customer: {
      findUnique: async (args: { where: { id: number } }) => {
        recordRead("FIND_CUSTOMER");

        if (args.where.id !== 10) {
          return null;
        }

        return {
          id: 10,
          phone: "+573001234567",
        };
      },
    },

    sale: {
      findMany: async (args: {
        where: {
          id?: { not: number };
        };
      }) => {
        recordRead("FIND_SALES");

        assert.equal(args.where.id?.not, 500);

        const customer = {
          customerId: 10,
          customer: { name: "Customer 10" },
        };

        if (options.remainingPurchaseHistory === "EXISTING") {
          return [
            {
              id: 501,
              saleAppointments: [{ appointment: customer }],
              lineItems: [{ appointment: customer }],
            },
          ];
        }

        if (options.remainingPurchaseHistory === "AMBIGUOUS") {
          return [
            {
              id: 501,
              saleAppointments: [
                { appointment: customer },
                {
                  appointment: {
                    customerId: 20,
                    customer: { name: "Customer 20" },
                  },
                },
              ],
              lineItems: [{ appointment: null }],
            },
          ];
        }

        return [];
      },
    },

    loyaltyMember: {
      findUnique: async (args: { where: { id: number } }) => {
        recordRead("FIND_MEMBER");

        if (options.missingMember || args.where.id !== 1) {
          return null;
        }

        return {
          id: 1,
          customerId: 10,
          status: options.memberStatus ?? "ACTIVE",
        };
      },
    },

    loyaltyRedemption: {
      findUnique: async (args: { where: { saleId: number } }) => {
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
              args.where.status.in.includes(redemption.status),
          )
          .sort((a, b) => a.id - b.id);

        return structuredClone(records.slice(0, args.take ?? records.length));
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

      updateMany: async (args: {
        where: {
          id: number;
          memberId: number;
          status: string;

          redeemedAt: Date;
          expiredAt: null;
          revokedAt: null;

          expiresAt: Date;
        };

        data: Partial<LoyaltyReward>;
      }) => {
        calls.push("UPDATE_REWARD");

        if (options.failUpdate) {
          throw new Error("Simulated reward restoration update failure");
        }

        if (options.updateConflict) {
          return { count: 0 };
        }

        const where = args.where;

        const records = rewards.filter(
          (reward) =>
            reward.id === where.id &&
            reward.memberId === where.memberId &&
            reward.status === where.status &&
            reward.redeemedAt?.getTime() === where.redeemedAt.getTime() &&
            reward.expiredAt === where.expiredAt &&
            reward.revokedAt === where.revokedAt &&
            reward.expiresAt.getTime() === where.expiresAt.getTime(),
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
    },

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

      findMany: async (args: {
        where: {
          idempotencyKey: {
            in: string[];
          };
        };
      }) => {
        recordRead("FIND_RESOLUTION_AUDITS");

        return structuredClone(
          audits.filter((audit) =>
            args.where.idempotencyKey.in.includes(audit.idempotencyKey),
          ),
        );
      },

      create: async (args: { data: Record<string, unknown> }) => {
        calls.push("CREATE_AUDIT");

        if (options.failAuditWrite) {
          throw new Error("Simulated reward restoration audit failure");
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
    stamps,
    visits,
    audits,
  };
}

const validInput: LoyaltyRewardRestorationInput = {
  memberId: 1,
  saleId: 500,

  reason: "Full refund",
  actorUserId: 8,

  programVersion: 1,
  now,
};

function restore(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyRewardRestorationInput> = {},
) {
  return restoreLoyaltyRedeemedReward(tx, {
    ...validInput,
    ...changes,
  });
}

// Successful milestone reward restoration.

test("restores a valid fully refunded milestone reward", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx);

  assert.equal(result.status, "RESTORED");
  assert.equal(result.reward.status, "AVAILABLE");
  assert.equal(result.requiresOwnerReview, false);
  assert.equal(result.reviewReason, null);
});

test("clears the previous reward redemption timestamp", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx);

  assert.equal(result.reward.redeemedAt, null);
  assert.equal(result.reward.expiredAt, null);
  assert.equal(result.reward.revokedAt, null);
});

test("restores the original reward instead of creating another reward", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx);

  assert.equal(result.reward.id, 100);
  assert.equal(db.rewards.length, 1);

  assert.equal(result.reward.idempotencyKey, "loyalty-milestone:1:1-2-3-4-5");
});

test("preserves all original reward financial terms", async () => {
  const original = createReward();

  const db = createMockTransaction({
    rewards: [original],
  });

  const result = await restore(db.tx);

  assert.deepEqual(result.reward, {
    ...original,

    status: "AVAILABLE",
    redeemedAt: null,
    reason: null,

    updatedAt: now,
  });
});

test("preserves full milestone commission protection", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx);

  assert.equal(result.reward.protectTechnicianCommissions, true);

  assert.equal(result.reward.discountPercent, 20);
  assert.equal(result.reward.maximumDiscount, 40000);
  assert.equal(result.reward.minimumPurchase, 60000);
});

test("does not extend the original reward validity", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx);

  assert.deepEqual(result.reward.expiresAt, expiresAt);

  assert.deepEqual(result.reward.issuedAt, issuedAt);

  assert.equal(result.reward.validityDays, 60);
});

test("preserves original consumed stamps", async () => {
  const db = createMockTransaction();

  const before = structuredClone(db.stamps);

  await restore(db.tx);

  assert.deepEqual(db.stamps, before);

  assert.ok(
    db.stamps.every(
      (stamp) => stamp.status === "CONSUMED" && stamp.rewardId === 100,
    ),
  );
});

test("does not modify original qualifying visits", async () => {
  const db = createMockTransaction();

  const before = structuredClone(db.visits);

  await restore(db.tx);

  assert.deepEqual(db.visits, before);
});

test("preserves the original reversed redemption", async () => {
  const db = createMockTransaction();

  const before = structuredClone(db.redemptions);

  await restore(db.tx);

  assert.deepEqual(db.redemptions, before);
});

test("does not modify other accumulated rewards", async () => {
  const other = createReward({
    id: 101,
    status: "AVAILABLE",
    redeemedAt: null,
    idempotencyKey: "loyalty-milestone:1:6-7-8-9-10",
  });

  const db = createMockTransaction({
    rewards: [createReward(), other],
  });

  await restore(db.tx);

  assert.deepEqual(db.rewards[1], other);
});

// Original expiration safeguards.

test("marks rewards expired when original validity has passed", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx, {
    now: new Date("2027-01-10T15:00:00.000Z"),
  });

  assert.equal(result.status, "EXPIRED");
  assert.equal(result.reward.status, "EXPIRED");
  assert.equal(result.reward.redeemedAt, null);
});

test("preserves the original expiration on expired rewards", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx, {
    now: new Date("2027-01-10T15:00:00.000Z"),
  });

  assert.deepEqual(result.reward.expiredAt, expiresAt);

  assert.deepEqual(result.reward.expiresAt, expiresAt);

  assert.equal(result.reward.reason, "ORIGINAL_VALIDITY_EXPIRED");
});

test("does not restore rewards at the exact expiration boundary", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx, {
    now: expiresAt,
  });

  assert.equal(result.status, "EXPIRED");
});

test("restores rewards immediately before expiration", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx, {
    now: new Date(expiresAt.getTime() - 1),
  });

  assert.equal(result.status, "RESTORED");
});

test("expired rewards do not require stamp restoration eligibility checks", async () => {
  const db = createMockTransaction({
    stamps: [],
    visits: [],
  });

  const result = await restore(db.tx, {
    now: expiresAt,
  });

  assert.equal(result.status, "EXPIRED");

  assert.ok(!db.calls.includes("FIND_STAMPS"));
});

// Membership and welcome eligibility.

test("suspended memberships require OWNER review", async () => {
  const db = createMockTransaction({
    memberStatus: "SUSPENDED",
  });

  const result = await restore(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reviewReason, "MEMBER_NOT_ACTIVE");

  assert.equal(db.rewards[0].status, "REDEEMED");

  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("blocks automatic welcome restoration pending refund-aware eligibility", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
    audits: [createWelcomeReversalAudit()],

    stamps: [],
    visits: [],
  });

  const result = await restore(db.tx);

  assert.equal(result.requiresOwnerReview, true);

  assert.equal(
    result.reviewReason,
    "WELCOME_FINANCIAL_REFUND_VERIFICATION_REQUIRED",
  );

  assert.equal(db.rewards[0].status, "REDEEMED");
  assert.equal(db.audits.length, 1);

  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("expired welcome rewards are not automatically restored", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
    audits: [createWelcomeReversalAudit()],

    stamps: [],
    visits: [],
  });

  const result = await restore(db.tx, {
    now: new Date("2026-12-11T15:00:00.000Z"),
  });

  assert.equal(result.status, "EXPIRED");

  assert.equal(result.reward.protectTechnicianCommissions, false);
});

// Underlying milestone stamp eligibility.

test("missing original stamps require OWNER review", async () => {
  const db = createMockTransaction({
    stamps: createStamps().slice(0, 4),
  });

  const result = await restore(db.tx);

  assert.equal(result.requiresOwnerReview, true);

  assert.equal(result.reviewReason, "MILESTONE_STAMP_COUNT_MISMATCH");

  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("invalidated original stamps prevent automatic restoration", async () => {
  const stamps = createStamps();

  stamps[0].status = "REVERSED";
  stamps[0].reversedAt = now;
  stamps[0].reason = "Original purchase refunded";

  const db = createMockTransaction({ stamps });

  const result = await restore(db.tx);

  assert.equal(result.requiresOwnerReview, true);

  assert.equal(result.reviewReason, "MILESTONE_STAMP_INVALIDATED");

  assert.equal(db.rewards[0].status, "REDEEMED");
});

test("expired underlying stamps prevent automatic restoration", async () => {
  const stamps = createStamps();

  stamps[0].status = "EXPIRED";
  stamps[0].expiredAt = now;

  const db = createMockTransaction({ stamps });

  const result = await restore(db.tx);

  assert.equal(result.reviewReason, "MILESTONE_STAMP_INVALIDATED");
});

test("rejects stamps belonging to another member", async () => {
  const stamps = createStamps();

  stamps[0].memberId = 2;

  const db = createMockTransaction({ stamps });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_INVALID_RESTORATION_STAMP_IDENTITY/,
  );
});

test("rejects duplicate underlying stamp identifiers", async () => {
  const stamps = createStamps();

  stamps[1].id = stamps[0].id;

  const db = createMockTransaction({ stamps });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_INVALID_RESTORATION_STAMP_IDENTITY/,
  );
});

test("rejects duplicate original qualifying visit dates", async () => {
  const stamps = createStamps();

  stamps[1].visitDate = stamps[0].visitDate;

  const db = createMockTransaction({ stamps });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_INVALID_RESTORATION_STAMP_IDENTITY/,
  );
});

test("rejects missing stamp consumption timestamps", async () => {
  const stamps = createStamps();

  stamps[0].consumedAt = null;

  const db = createMockTransaction({ stamps });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_INVALID_RESTORATION_STAMP_HISTORY/,
  );
});

test("manual milestone stamps require administrative review", async () => {
  const stamps = createStamps();

  stamps[0].source = "MANUAL_ADJUSTMENT";

  const db = createMockTransaction({ stamps });

  const result = await restore(db.tx);

  assert.equal(result.reviewReason, "MANUAL_STAMP_REQUIRES_REVIEW");
});

test("missing original stamp sale requires OWNER review", async () => {
  const stamps = createStamps();

  stamps[0].saleId = null;

  const db = createMockTransaction({ stamps });

  const result = await restore(db.tx);

  assert.equal(result.reviewReason, "MILESTONE_STAMP_MISSING_SALE");
});

test("missing qualifying visits prevent automatic restoration", async () => {
  const stamps = createStamps();

  const db = createMockTransaction({
    stamps,

    visits: stamps.slice(1).map((stamp) => createVisit(stamp)),
  });

  const result = await restore(db.tx);

  assert.equal(result.reviewReason, "MILESTONE_QUALIFYING_VISIT_INVALIDATED");
});

test("reversed qualifying visits prevent automatic restoration", async () => {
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

  const result = await restore(db.tx);

  assert.equal(result.reviewReason, "MILESTONE_QUALIFYING_VISIT_INVALIDATED");
});

test("inconsistent qualifying financial snapshots prevent restoration", async () => {
  const stamps = createStamps();

  const visits = stamps.map((stamp) => createVisit(stamp));

  visits[0].qualifyingAmount = 90000;

  const db = createMockTransaction({
    stamps,
    visits,
  });

  const result = await restore(db.tx);

  assert.equal(result.requiresOwnerReview, true);

  assert.equal(result.reviewReason, "MILESTONE_QUALIFYING_VISIT_INVALIDATED");
});

test("validates all five underlying stamps before modifying the reward", async () => {
  const stamps = createStamps();

  stamps[4].status = "REVERSED";
  stamps[4].reversedAt = now;

  const db = createMockTransaction({ stamps });

  const result = await restore(db.tx);

  assert.equal(result.requiresOwnerReview, true);

  assert.ok(!db.calls.includes("UPDATE_REWARD"));

  assert.equal(db.audits.length, 1);
});

// Restoration audit history.

test("generates a deterministic reward restoration audit key", () => {
  assert.equal(
    getLoyaltyRewardRestorationAuditKey(20),
    "loyalty-audit:reward-restored:20",
  );
});

test("generates a separate refund expiration audit key", () => {
  assert.equal(
    getLoyaltyRefundExpirationAuditKey(20),
    "loyalty-audit:reward-expired-after-refund:20",
  );
});

test("rejects invalid restoration audit identifiers", () => {
  for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => getLoyaltyRewardRestorationAuditKey(id),
      /LOYALTY_INVALID_REDEMPTION_ID/,
    );

    assert.throws(
      () => getLoyaltyRefundExpirationAuditKey(id),
      /LOYALTY_INVALID_REDEMPTION_ID/,
    );
  }
});

test("creates an immutable reward restoration audit", async () => {
  const db = createMockTransaction();

  await restore(db.tx);

  assert.equal(db.audits.length, 2);

  const audit = db.audits[1];

  assert.equal(audit.action, "REWARD_RESTORED");
  assert.equal(audit.entityType, "LoyaltyReward");
  assert.equal(audit.entityId, 100);
  assert.equal(audit.memberId, 1);
  assert.equal(audit.actorUserId, 8);
});

test("preserves original financial terms in the restoration audit", async () => {
  const db = createMockTransaction();

  await restore(db.tx);

  assert.deepEqual(db.audits[1].previousState, {
    status: "REDEEMED",
    redeemedAt: redeemedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),

    discountPercent: 20,
    maximumDiscount: 40000,
    minimumPurchase: 60000,

    protectTechnicianCommissions: true,
  });

  assert.deepEqual(db.audits[1].newState, {
    status: "AVAILABLE",
    redeemedAt: null,
    expiredAt: null,
    expiresAt: expiresAt.toISOString(),
    resolvedAt: now.toISOString(),
  });
});

test("records original and current program revisions", async () => {
  const db = createMockTransaction();

  await restore(db.tx, {
    programVersion: 2,
  });

  assert.equal(db.audits[1].programVersion, 2);
  assert.equal(db.rewards[0].programVersion, 1);

  assert.deepEqual(db.audits[1].metadata, {
    saleId: 500,
    rewardId: 100,
    redemptionId: 20,
    originalProgramVersion: 1,
    originalRewardExpiresAt: expiresAt.toISOString(),
  });
});

test("creates a separate expiration audit for expired refunded rewards", async () => {
  const db = createMockTransaction();

  await restore(db.tx, {
    now: expiresAt,
  });

  const audit = db.audits[1];

  assert.equal(audit.action, "REWARD_EXPIRED");

  assert.equal(
    audit.idempotencyKey,
    "loyalty-audit:reward-expired-after-refund:20",
  );
});

test("updates the reward before writing the restoration audit", async () => {
  const db = createMockTransaction();

  await restore(db.tx);

  assert.ok(db.calls.indexOf("UPDATE_REWARD") >= 0);

  assert.ok(
    db.calls.indexOf("CREATE_AUDIT") > db.calls.indexOf("UPDATE_REWARD"),
  );
});

// Duplicate restoration protection.

test("repeated restoration does not duplicate reward adjustments", async () => {
  const db = createMockTransaction();

  const first = await restore(db.tx);
  const second = await restore(db.tx);

  assert.equal(first.status, "RESTORED");
  assert.equal(second.status, "ALREADY_PROCESSED");

  assert.deepEqual(first.reward, second.reward);

  assert.equal(db.audits.length, 2);

  assert.equal(db.calls.filter((call) => call === "UPDATE_REWARD").length, 1);
});

test("repeated expiration resolution does not duplicate audits", async () => {
  const db = createMockTransaction();

  await restore(db.tx, {
    now: expiresAt,
  });

  const result = await restore(db.tx, {
    now: expiresAt,
  });

  assert.equal(result.status, "ALREADY_PROCESSED");
  assert.equal(result.reward.status, "EXPIRED");
  assert.equal(db.audits.length, 2);
});

test("old restoration retries cannot reactivate a subsequently redeemed reward", async () => {
  const db = createMockTransaction();

  await restore(db.tx);

  const later = new Date("2026-11-26T15:00:00.000Z");

  Object.assign(db.rewards[0], {
    status: "REDEEMED",
    redeemedAt: later,
  });

  db.redemptions.push(
    createRedemption({
      id: 21,
      saleId: 501,

      status: "COMPLETED",

      redemptionDate: "2026-11-26",
      redeemedAt: later,

      reversedAt: null,
      reversalReason: null,

      idempotencyKey: "loyalty-redemption:checkout:501",
    }),
  );

  const before = structuredClone(db.rewards);

  const result = await restore(db.tx, {
    now: later,
  });

  assert.equal(result.status, "ALREADY_PROCESSED");

  assert.deepEqual(db.rewards, before);
  assert.equal(db.rewards[0].status, "REDEEMED");
});

test("rejects conflicting restoration and expiration audit history", async () => {
  const original = createMockTransaction();

  await restore(original.tx);

  const restorationAudit = original.audits[1];

  const db = createMockTransaction({
    audits: [
      ...original.audits,

      {
        ...restorationAudit,

        id: 3,
        action: "REWARD_EXPIRED",

        idempotencyKey: "loyalty-audit:reward-expired-after-refund:20",
      },
    ],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_CONFLICTING_REWARD_RESTORATION_HISTORY/,
  );
});

test("rejects inconsistent previous restoration audit ownership", async () => {
  const original = createMockTransaction();

  await restore(original.tx);

  const db = createMockTransaction({
    audits: [
      createReversalAudit(),

      {
        ...original.audits[1],
        memberId: 2,
      },
    ],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_INVALID_REWARD_RESTORATION_HISTORY/,
  );
});

// Reversal authorization and audit integrity.

test("rejects restoration without a reversed redemption", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "COMPLETED",
        reversedAt: null,
        reversalReason: null,
      }),
    ],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_REDEMPTION_NOT_ELIGIBLE_FOR_RESTORATION/,
  );
});

test("rejects missing full-refund reversal audits", async () => {
  const db = createMockTransaction({
    audits: [],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_REWARD_RESTORATION_MISSING_REVERSAL_AUDIT/,
  );
});

test("rejects reversal audits that do not confirm a full refund", async () => {
  const db = createMockTransaction({
    audits: [
      createReversalAudit({
        newState: {
          status: "REVERSED",
          fullyRefunded: false,
          correctedEligibleAmount: 50000,
          reversedAt: reversedAt.toISOString(),
        },
      }),
    ],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_INVALID_RESTORATION_REVERSAL_AUDIT/,
  );
});

test("rejects mismatched original refund sale identifiers", async () => {
  const db = createMockTransaction({
    audits: [
      createReversalAudit({
        metadata: {
          saleId: 999,
          rewardId: 100,
        },
      }),
    ],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_INVALID_RESTORATION_REVERSAL_AUDIT/,
  );
});

test("rejects rewards with another effective redemption", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption(),

      createRedemption({
        id: 21,
        saleId: 501,

        status: "COMPLETED",
        reversedAt: null,
        reversalReason: null,

        idempotencyKey: "loyalty-redemption:checkout:501",
      }),
    ],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_REWARD_RESTORATION_EFFECTIVE_REDEMPTION/,
  );
});

// Original financial and lifecycle integrity.

test("rejects missing redemption records", async () => {
  const db = createMockTransaction({
    redemptions: [],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_REWARD_RESTORATION_REDEMPTION_NOT_FOUND/,
  );
});

test("rejects missing memberships", async () => {
  const db = createMockTransaction({
    missingMember: true,
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_REWARD_RESTORATION_MEMBER_NOT_FOUND/,
  );
});

test("rejects missing reward records", async () => {
  const db = createMockTransaction({
    rewards: [],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_REWARD_RESTORATION_REWARD_NOT_FOUND/,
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
    () => restore(db.tx),
    /LOYALTY_REWARD_RESTORATION_REWARD_NOT_FOUND/,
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
    () => restore(db.tx),
    /LOYALTY_INVALID_RESTORATION_REWARD_TYPE/,
  );
});

test("rejects altered original discount snapshots", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        discountAmount: 30000,
      }),
    ],
  });

  await assert.rejects(
    () => restore(db.tx),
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
    () => restore(db.tx),
    /LOYALTY_REDEMPTION_FINANCIAL_MISMATCH/,
  );
});

test("rejects mismatched original reward expiration", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        rewardExpiresAt: new Date("2027-02-01T15:00:00.000Z"),
      }),
    ],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_REDEMPTION_EXPIRATION_MISMATCH/,
  );
});

test("rejects unresolved rewards already marked available", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        status: "AVAILABLE",
        redeemedAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_INCONSISTENT_RESTORATION_REWARD/,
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
    () => restore(db.tx),
    /LOYALTY_INCONSISTENT_RESTORATION_REWARD/,
  );
});

// Input validation.

test("rejects invalid restoration identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const changes of [
    { memberId: 0 },
    { saleId: -1 },
    { memberId: 1.5 },
    { saleId: 2_147_483_648 },
  ]) {
    await assert.rejects(
      () => restore(db.tx, changes),
      /LOYALTY_INVALID_REWARD_RESTORATION_IDENTITY/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid staff actor identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => restore(db.tx, { actorUserId: 0 }),
    /LOYALTY_INVALID_ACTOR_ID/,
  );

  assert.equal(db.calls.length, 0);
});

test("rejects invalid program versions", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => restore(db.tx, { programVersion: 0 }),
    /LOYALTY_INVALID_PROGRAM_VERSION/,
  );
});

test("rejects invalid restoration timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      restore(db.tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_REWARD_RESTORATION_TIMESTAMP/,
  );
});

test("rejects restoration before the original reversal", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      restore(db.tx, {
        now: new Date(reversedAt.getTime() - 1),
      }),
    /LOYALTY_REDEMPTION_NOT_ELIGIBLE_FOR_RESTORATION/,
  );
});

test("rejects empty or excessively long restoration reasons", async () => {
  const db = createMockTransaction();

  for (const reason of ["", "   ", "x".repeat(501)]) {
    await assert.rejects(
      () => restore(db.tx, { reason }),
      /LOYALTY_INVALID_REWARD_RESTORATION_REASON/,
    );
  }

  assert.equal(db.calls.length, 0);
});

// Database failure propagation.

test("propagates all required database read failures", async () => {
  for (const name of [
    "FIND_REDEMPTION",
    "FIND_MEMBER",
    "FIND_REWARD",
    "FIND_AUDIT",
    "FIND_RESOLUTION_AUDITS",
    "FIND_EFFECTIVE_REDEMPTIONS",
    "FIND_STAMPS",
    "FIND_VISIT",
  ]) {
    const db = createMockTransaction({
      failRead: name,
    });

    await assert.rejects(
      () => restore(db.tx),
      new RegExp(`Simulated read failure: ${name}`),
    );
  }
});

test("propagates reward restoration update failures", async () => {
  const db = createMockTransaction({
    failUpdate: true,
  });

  await assert.rejects(
    () => restore(db.tx),
    /Simulated reward restoration update failure/,
  );

  assert.equal(db.audits.length, 1);
});

test("rejects conditional reward restoration conflicts", async () => {
  const db = createMockTransaction({
    updateConflict: true,
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_REWARD_RESTORATION_CONFLICT/,
  );

  assert.equal(db.rewards[0].status, "REDEEMED");
  assert.equal(db.audits.length, 1);
});

test("verifies the final persisted restoration state", async () => {
  const db = createMockTransaction({
    skipUpdate: true,
  });

  await assert.rejects(
    () => restore(db.tx),
    /LOYALTY_REWARD_RESTORATION_VERIFICATION_FAILED/,
  );

  assert.equal(db.audits.length, 1);
});

test("propagates restoration audit failures to the surrounding transaction", async () => {
  const db = createMockTransaction({
    failAuditWrite: true,
  });

  await assert.rejects(
    () => restore(db.tx),
    /Simulated reward restoration audit failure/,
  );

  assert.ok(db.calls.includes("UPDATE_REWARD"));
  assert.ok(db.calls.includes("CREATE_AUDIT"));

  assert.equal(db.audits.length, 1);
});

test("does not mutate the supplied restoration input", async () => {
  const db = createMockTransaction();

  const input = structuredClone(validInput);
  const before = structuredClone(input);

  await restoreLoyaltyRedeemedReward(db.tx, input);

  assert.deepEqual(input, before);
});

// Original milestone stamp-set integrity.

test("verifies the exact original milestone stamp set", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx);

  assert.equal(result.status, "RESTORED");

  assert.equal(result.reward.idempotencyKey, "loyalty-milestone:1:1-2-3-4-5");
});

test("rejects restoration when the original reward key identifies different stamps", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        idempotencyKey: "loyalty-milestone:1:1-2-3-4-6",
      }),
    ],
  });

  const result = await restore(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reviewReason, "MILESTONE_ORIGINAL_STAMP_SET_MISMATCH");

  assert.equal(db.rewards[0].status, "REDEEMED");
  assert.equal(db.audits.length, 1);

  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("rejects substituted stamps even when all five visits qualify", async () => {
  const stamps = createStamps();

  stamps[4] = createStamp(6);

  const db = createMockTransaction({
    stamps,
  });

  const result = await restore(db.tx);

  assert.equal(result.requiresOwnerReview, true);

  assert.equal(result.reviewReason, "MILESTONE_ORIGINAL_STAMP_SET_MISMATCH");

  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("rejects malformed original milestone reward identifiers", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        idempotencyKey: "invalid-milestone-key",
      }),
    ],
  });

  const result = await restore(db.tx);

  assert.equal(result.reviewReason, "MILESTONE_ORIGINAL_STAMP_SET_MISMATCH");

  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("original stamp verification is independent of stamp ordering", async () => {
  const db = createMockTransaction({
    stamps: createStamps().reverse(),
  });

  const result = await restore(db.tx);

  assert.equal(result.status, "RESTORED");
});

test("does not reactivate expired rewards with mismatched stamp sets", async () => {
  const db = createMockTransaction({
    rewards: [
      createReward({
        idempotencyKey: "loyalty-milestone:1:1-2-3-4-6",
      }),
    ],
  });

  const result = await restore(db.tx, {
    now: expiresAt,
  });

  assert.equal(result.status, "EXPIRED");
  assert.equal(result.reward.status, "EXPIRED");
});
// Welcome restoration eligibility integration.

test("eligible welcome refunds still require financial verification", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
    audits: [createWelcomeReversalAudit()],

    stamps: [],
    visits: [],

    remainingPurchaseHistory: "NONE",
  });

  const result = await restore(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(
    result.reviewReason,
    "WELCOME_FINANCIAL_REFUND_VERIFICATION_REQUIRED",
  );

  assert.equal(db.rewards[0].status, "REDEEMED");
  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("another completed purchase blocks welcome restoration", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
    audits: [createWelcomeReversalAudit()],

    stamps: [],
    visits: [],

    remainingPurchaseHistory: "EXISTING",
  });

  const result = await restore(db.tx);

  assert.equal(result.requiresOwnerReview, true);

  assert.equal(result.reviewReason, "OTHER_COMPLETED_PURCHASE_EXISTS");

  assert.equal(db.rewards[0].status, "REDEEMED");
  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("ambiguous remaining purchases block welcome restoration", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
    audits: [createWelcomeReversalAudit()],

    stamps: [],
    visits: [],

    remainingPurchaseHistory: "AMBIGUOUS",
  });

  const result = await restore(db.tx);

  assert.equal(result.requiresOwnerReview, true);

  assert.equal(
    result.reviewReason,
    "REMAINING_PURCHASE_HISTORY_REQUIRES_REVIEW",
  );

  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("inconsistent welcome refund financial evidence blocks restoration", async () => {
  const audit = createWelcomeReversalAudit();

  audit.previousState = {
    status: "COMPLETED",
    rewardId: 100,
    eligibleSubtotal: 100000,

    discountAmount: 20000,
    finalEligibleAmount: 80000,

    protectedCommissionBaseAmount: 0,

    redeemedAt: redeemedAt.toISOString(),
    reversedAt: null,
  };

  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
    audits: [audit],

    stamps: [],
    visits: [],
  });

  const result = await restore(db.tx);

  assert.equal(result.requiresOwnerReview, true);

  assert.equal(result.reviewReason, "FULL_REFUND_EVIDENCE_INVALID");

  assert.ok(!db.calls.includes("FIND_SALES"));
  assert.ok(!db.calls.includes("UPDATE_REWARD"));
});

test("blocked welcome restoration preserves original financial terms", async () => {
  const original = createWelcomeReward();

  const db = createMockTransaction({
    rewards: [original],
    redemptions: [createWelcomeRedemption()],
    audits: [createWelcomeReversalAudit()],

    stamps: [],
    visits: [],
  });

  await restore(db.tx);

  assert.deepEqual(db.rewards[0], original);

  assert.equal(db.rewards[0].protectTechnicianCommissions, false);

  assert.equal(db.rewards[0].discountPercent, 10);
  assert.equal(db.rewards[0].maximumDiscount, 20000);
});

test("repeated blocked welcome restoration does not modify loyalty records", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
    audits: [createWelcomeReversalAudit()],

    stamps: [],
    visits: [],
  });

  const before = structuredClone({
    rewards: db.rewards,
    redemptions: db.redemptions,
    audits: db.audits,
  });

  const first = await restore(db.tx);
  const second = await restore(db.tx);

  assert.deepEqual(first, second);

  assert.deepEqual(
    {
      rewards: db.rewards,
      redemptions: db.redemptions,
      audits: db.audits,
    },
    before,
  );
});

test("milestone restoration does not query welcome purchase history", async () => {
  const db = createMockTransaction();

  const result = await restore(db.tx);

  assert.equal(result.status, "RESTORED");

  assert.ok(!db.calls.includes("FIND_CUSTOMER"));
  assert.ok(!db.calls.includes("FIND_SALES"));
});

test("expired welcome rewards do not query remaining purchase history", async () => {
  const db = createMockTransaction({
    rewards: [createWelcomeReward()],
    redemptions: [createWelcomeRedemption()],
    audits: [createWelcomeReversalAudit()],

    stamps: [],
    visits: [],
  });

  const result = await restore(db.tx, {
    now: new Date("2026-12-11T15:00:00.000Z"),
  });

  assert.equal(result.status, "EXPIRED");

  assert.ok(!db.calls.includes("FIND_CUSTOMER"));
  assert.ok(!db.calls.includes("FIND_SALES"));
});
// Administrative restrictions during reward restoration.

function createRestorationReview(
  changes: Partial<LoyaltyPendingReview> = {},
): LoyaltyPendingReview {
  return {
    id: 1,
    memberId: 1,
    saleId: 900,

    rewardId: 100,
    stampId: null,
    redemptionId: 20,

    type: "PARTIAL_REFUND",

    ...changes,
  };
}

function restoreWithRestrictions(db: ReturnType<typeof createMockTransaction>) {
  return restoreLoyaltyRedeemedReward(db.tx, {
    memberId: 1,
    saleId: 500,

    reason: "Full refund",
    actorUserId: 8,

    programVersion: 1,

    now,
  });
}

test("pending reward review prevents automatic restoration", async () => {
  const db = createMockTransaction({
    pendingReviews: [createRestorationReview()],
  });

  const result = await restoreWithRestrictions(db);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reviewReason, "PENDING_ADMINISTRATIVE_REVIEW");

  assert.equal(result.requiresOwnerReview, true);
  assert.equal(result.reward.status, "REDEEMED");
  assert.equal(result.redemption.status, "REVERSED");
});

test("pending redemption review prevents automatic restoration", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRestorationReview({
        type: "INCONSISTENT_ACTIVITY",
        rewardId: 999,
      }),
    ],
  });

  const result = await restoreWithRestrictions(db);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reviewReason, "PENDING_ADMINISTRATIVE_REVIEW");
});

test("pending review on refunded sale prevents restoration", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRestorationReview({
        saleId: 500,

        rewardId: 200,
        redemptionId: 30,
      }),
    ],
  });

  const result = await restoreWithRestrictions(db);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");
});

test("unknown attribution on refunded sale prevents restoration", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRestorationReview({
        memberId: null,
        saleId: 500,

        type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

        rewardId: null,
        redemptionId: null,
      }),
    ],
  });

  const result = await restoreWithRestrictions(db);

  assert.equal(result.reviewReason, "PENDING_ADMINISTRATIVE_REVIEW");
});

test("unidentified inconsistent activity prevents reward restoration", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRestorationReview({
        type: "INCONSISTENT_ACTIVITY",

        rewardId: null,
        redemptionId: null,
      }),
    ],
  });

  const result = await restoreWithRestrictions(db);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");
});

test("a disputed original milestone stamp prevents restoration", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRestorationReview({
        type: "MANUAL_STAMP_REVIEW",

        rewardId: null,
        redemptionId: null,

        stampId: 1,
      }),
    ],
  });

  const result = await restoreWithRestrictions(db);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reviewReason, "MILESTONE_STAMP_PENDING_REVIEW");

  assert.equal(result.reward.status, "REDEEMED");
});

test("unrelated disputed stamps preserve valid restoration", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRestorationReview({
        type: "MANUAL_STAMP_REVIEW",

        rewardId: null,
        redemptionId: null,

        stampId: 999,
      }),
    ],
  });

  const result = await restoreWithRestrictions(db);

  assert.equal(result.status, "RESTORED");
  assert.equal(result.reward.status, "AVAILABLE");
});

test("unrelated reward reviews preserve valid restoration", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRestorationReview({
        rewardId: 200,
        redemptionId: 30,
      }),
    ],
  });

  const result = await restoreWithRestrictions(db);

  assert.equal(result.status, "RESTORED");

  assert.deepEqual(result.reward.expiresAt, expiresAt);
});

test("another member's unrelated review does not block restoration", async () => {
  const db = createMockTransaction({
    pendingReviews: [
      createRestorationReview({
        memberId: 2,
        rewardId: 200,
        redemptionId: 30,
      }),
    ],
  });

  const result = await restoreWithRestrictions(db);

  assert.equal(result.status, "RESTORED");
});

test("pending review prevents automatic reward expiration following refund", async () => {
  const db = createMockTransaction({
    pendingReviews: [createRestorationReview()],
  });

  const result = await restoreLoyaltyRedeemedReward(db.tx, {
    memberId: 1,
    saleId: 500,

    reason: "Full refund",
    actorUserId: 8,

    programVersion: 1,

    now: new Date("2027-01-10T15:00:00.000Z"),
  });

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reward.status, "REDEEMED");

  assert.deepEqual(result.reward.expiresAt, expiresAt);
});

test("restoration fails safely when restriction lookup fails", async () => {
  const db = createMockTransaction({
    failReviewRestrictionRead: true,
  });

  await assert.rejects(
    () => restoreWithRestrictions(db),
    /Simulated review restriction lookup failure/,
  );
});

test("completed restoration retries bypass new restriction lookups", async () => {
  const db = createMockTransaction({
    pendingReviews: [],
  });

  const first = await restoreWithRestrictions(db);

  assert.equal(first.status, "RESTORED");

  const second = await restoreWithRestrictions(db);

  assert.equal(second.status, "ALREADY_PROCESSED");

  assert.equal(
    db.calls.filter((call) => call === "FIND_REVIEW_RESTRICTIONS").length,
    1,
  );
});
