import assert from "node:assert/strict";
import { test } from "node:test";

import {
  Prisma,
  type LoyaltyReward,
  type LoyaltyStamp,
  type LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  issueAvailableLoyaltyMilestones,
  type LoyaltyMilestoneIssuanceInput,
} from "../src/lib/loyalty/milestone-issuance";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
} from "../src/lib/loyalty/types";

const now = new Date("2026-11-25T15:00:00.000Z");

const enrolledAt = new Date("2025-10-01T15:00:00.000Z");

const program: LoyaltyProgramConfig = {
  id: LOYALTY_PROGRAM_ID,
  ...LOYALTY_DEFAULTS,
  status: "ACTIVE",
  launchedAt: enrolledAt,
  pausedAt: null,
  createdAt: enrolledAt,
  updatedAt: now,
};

const member: LoyaltyMemberRecord = {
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
  termsVersion: "1.0",
  privacyPolicyAcceptedAt: enrolledAt,
  privacyPolicyVersion: "1.0",
  whatsappConsent: false,
  whatsappConsentUpdatedAt: null,
  appointmentWhatsappPreferencePhone: null,
  appointmentWhatsappConsentAt: null,
  suspendedAt: null,
  suspensionReason: null,
  createdAt: enrolledAt,
  updatedAt: now,
};

function createStamp(
  id: number,
  changes: Partial<LoyaltyStamp> = {},
): LoyaltyStamp {
  const earnedAt = new Date(Date.UTC(2026, 10, id, 15));

  return {
    id,
    memberId: member.id,
    saleId: 100 + id,
    rewardId: null,
    status: "AVAILABLE",
    source: "CHECKOUT",
    visitDate: earnedAt.toISOString().slice(0, 10),
    qualifyingAmount: 60000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,
    earnedAt,
    issuedAt: earnedAt,
    consumedAt: null,
    expiredAt: null,
    reversedAt: null,
    reason: null,
    idempotencyKey: `loyalty-stamp:checkout:1:${100 + id}`,
    createdAt: earnedAt,
    updatedAt: earnedAt,
    ...changes,
  };
}

function createStamps(count: number): LoyaltyStamp[] {
  return Array.from({ length: count }, (_, index) => createStamp(index + 1));
}

function createExistingReward(
  changes: Partial<LoyaltyReward> = {},
): LoyaltyReward {
  return {
    id: 900,
    memberId: member.id,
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
    redeemedAt: null,
    expiredAt: null,
    revokedAt: null,
    reason: null,
    idempotencyKey: "loyalty-milestone:1:101-102-103-104-105",
    createdAt: now,
    updatedAt: now,
    ...changes,
  };
}

type StampFilter = {
  id?: number | { in: number[] };
  memberId?: number;
  rewardId?: number | null;
  status?: string;
  consumedAt?: null;
  expiredAt?: null;
  reversedAt?: null;
};

type MockOptions = {
  stamps?: LoyaltyStamp[];
  rewards?: LoyaltyReward[];
  failRewardCreationAt?: number;
  failConsumption?: boolean;
  failAuditAction?: string;
  incorrectFinalBalance?: number;
};

function matchesStamp(stamp: LoyaltyStamp, where: StampFilter): boolean {
  if (typeof where.id === "number") {
    if (stamp.id !== where.id) {
      return false;
    }
  } else if (where.id) {
    if (!where.id.in.includes(stamp.id)) {
      return false;
    }
  }

  return (
    (where.memberId === undefined || stamp.memberId === where.memberId) &&
    (where.rewardId === undefined || stamp.rewardId === where.rewardId) &&
    (where.status === undefined || stamp.status === where.status) &&
    (where.consumedAt === undefined || stamp.consumedAt === where.consumedAt) &&
    (where.expiredAt === undefined || stamp.expiredAt === where.expiredAt) &&
    (where.reversedAt === undefined || stamp.reversedAt === where.reversedAt)
  );
}

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const stamps = (options.stamps ?? createStamps(5)).map((stamp) => ({
    ...stamp,
  }));

  const rewards = (options.rewards ?? []).map((reward) => ({ ...reward }));

  const audits: LoyaltyAuditLog[] = [];

  let rewardCreationCount = 0;

  const tx = {
    loyaltyStamp: {
      findMany: async (args: { where: StampFilter; orderBy?: unknown }) => {
        calls.push("FIND_STAMPS");

        const selected = stamps
          .filter((stamp) => matchesStamp(stamp, args.where))
          .map((stamp) => ({ ...stamp }));

        if (Array.isArray(args.orderBy)) {
          return selected.sort(
            (first, second) =>
              first.earnedAt.getTime() - second.earnedAt.getTime() ||
              first.id - second.id,
          );
        }

        return selected.sort((first, second) => first.id - second.id);
      },

      count: async (args: { where: StampFilter }) => {
        calls.push("COUNT_STAMPS");

        if (
          args.where.status === "AVAILABLE" &&
          args.where.rewardId === undefined &&
          options.incorrectFinalBalance !== undefined
        ) {
          return options.incorrectFinalBalance;
        }

        return stamps.filter((stamp) => matchesStamp(stamp, args.where)).length;
      },

      updateMany: async (args: {
        where: StampFilter;
        data: Partial<LoyaltyStamp>;
      }) => {
        calls.push(
          args.data.status === "CONSUMED" ? "CONSUME_STAMPS" : "EXPIRE_STAMPS",
        );

        if (options.failConsumption && args.data.status === "CONSUMED") {
          return { count: 0 };
        }

        const selected = stamps.filter((stamp) =>
          matchesStamp(stamp, args.where),
        );

        for (const stamp of selected) {
          Object.assign(stamp, args.data);
        }

        return {
          count: selected.length,
        };
      },
    },

    loyaltyReviewCase: {
      findMany: async () => [],
    },

    loyaltyReward: {
      findUnique: async (args: {
        where: {
          id?: number;
          idempotencyKey?: string;
        };
      }) => {
        calls.push("FIND_REWARD");

        return (
          rewards.find(
            (reward) =>
              (args.where.id === undefined || reward.id === args.where.id) &&
              (args.where.idempotencyKey === undefined ||
                reward.idempotencyKey === args.where.idempotencyKey),
          ) ?? null
        );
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

        rewardCreationCount++;

        if (options.failRewardCreationAt === rewardCreationCount) {
          throw new Error("Simulated reward creation failure");
        }

        const reward: LoyaltyReward = {
          ...args.data,
          id: Math.max(0, ...rewards.map((item) => item.id)) + 1,
          redeemedAt: null,
          expiredAt: null,
          revokedAt: null,
          reason: null,
          createdAt: now,
          updatedAt: now,
        };

        rewards.push(reward);

        return reward;
      },
    },

    loyaltyAuditLog: {
      findUnique: async (args: {
        where: {
          idempotencyKey: string;
        };
      }) => {
        calls.push("FIND_AUDIT");

        return (
          audits.find(
            (audit) => audit.idempotencyKey === args.where.idempotencyKey,
          ) ?? null
        );
      },

      create: async (args: { data: Record<string, unknown> }) => {
        calls.push(`AUDIT:${args.data.action}`);

        if (options.failAuditAction === args.data.action) {
          throw new Error("Simulated audit creation failure");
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
          id: audits.length + 1,
          createdAt: now,
        } as unknown as LoyaltyAuditLog;

        audits.push(audit);

        return audit;
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    stamps,
    rewards,
    audits,
  };
}

function issue(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyMilestoneIssuanceInput> = {},
) {
  return issueAvailableLoyaltyMilestones(tx, {
    program,
    member,
    now,
    actorUserId: 1,
    ...changes,
  });
}

test("does not issue a reward without available stamps", async () => {
  const db = createMockTransaction({
    stamps: [],
  });

  const result = await issue(db.tx);

  assert.equal(result.status, "NO_REWARD");
  assert.equal(result.reason, "INSUFFICIENT_STAMPS");
  assert.equal(result.issuedRewardCount, 0);
  assert.equal(result.remainingAvailableStamps, 0);
  assert.equal(db.rewards.length, 0);
});

test("does not issue a reward with four available stamps", async () => {
  const db = createMockTransaction({
    stamps: createStamps(4),
  });

  const result = await issue(db.tx);

  assert.equal(result.status, "NO_REWARD");
  assert.equal(result.issuedRewardCount, 0);
  assert.equal(result.remainingAvailableStamps, 4);
  assert.equal(db.audits.length, 0);
});

test("issues one reward from five available stamps", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx);

  assert.equal(result.status, "ISSUED");
  assert.equal(result.reason, null);
  assert.equal(result.issuedRewardCount, 1);
  assert.equal(result.consumedStampCount, 5);
  assert.equal(result.remainingAvailableStamps, 0);
  assert.equal(db.rewards.length, 1);
});

test("preserves two remaining stamps after seven visits", async () => {
  const db = createMockTransaction({
    stamps: createStamps(7),
  });

  const result = await issue(db.tx);

  assert.equal(result.issuedRewardCount, 1);
  assert.equal(result.consumedStampCount, 5);
  assert.equal(result.remainingAvailableStamps, 2);
});

test("issues two rewards from ten available stamps", async () => {
  const db = createMockTransaction({
    stamps: createStamps(10),
  });

  const result = await issue(db.tx);

  assert.equal(result.issuedRewardCount, 2);
  assert.equal(result.consumedStampCount, 10);
  assert.equal(result.remainingAvailableStamps, 0);
  assert.equal(db.rewards.length, 2);
});

test("issues two rewards and preserves two stamps from twelve visits", async () => {
  const db = createMockTransaction({
    stamps: createStamps(12),
  });

  const result = await issue(db.tx);

  assert.equal(result.issuedRewardCount, 2);
  assert.equal(result.consumedStampCount, 10);
  assert.equal(result.remainingAvailableStamps, 2);
});

test("supports more than two accumulated rewards", async () => {
  const db = createMockTransaction({
    stamps: createStamps(23),
  });

  const result = await issue(db.tx);

  assert.equal(result.issuedRewardCount, 4);
  assert.equal(result.consumedStampCount, 20);
  assert.equal(result.remainingAvailableStamps, 3);
});

test("consumes the oldest available stamps first", async () => {
  const db = createMockTransaction({
    stamps: createStamps(7).reverse(),
  });

  const result = await issue(db.tx);

  assert.deepEqual(result.rewards[0].consumedStampIds, [1, 2, 3, 4, 5]);

  assert.deepEqual(
    db.stamps
      .filter((stamp) => stamp.status === "AVAILABLE")
      .map((stamp) => stamp.id)
      .sort((a, b) => a - b),
    [6, 7],
  );
});

test("never reuses stamps across multiple rewards", async () => {
  const db = createMockTransaction({
    stamps: createStamps(10),
  });

  const result = await issue(db.tx);

  const consumedIds = result.rewards.flatMap((item) => item.consumedStampIds);

  assert.equal(consumedIds.length, 10);
  assert.equal(new Set(consumedIds).size, 10);

  assert.deepEqual(result.rewards[0].consumedStampIds, [1, 2, 3, 4, 5]);

  assert.deepEqual(result.rewards[1].consumedStampIds, [6, 7, 8, 9, 10]);
});

test("links each reward to exactly five consumed stamps", async () => {
  const db = createMockTransaction({
    stamps: createStamps(15),
  });

  await issue(db.tx);

  for (const reward of db.rewards) {
    const linked = db.stamps.filter(
      (stamp) => stamp.rewardId === reward.id && stamp.status === "CONSUMED",
    );

    assert.equal(linked.length, 5);
  }
});

test("allows new rewards when previous rewards remain available", async () => {
  const db = createMockTransaction({
    rewards: [createExistingReward()],
  });

  const result = await issue(db.tx);

  assert.equal(result.issuedRewardCount, 1);
  assert.equal(db.rewards.length, 2);

  assert.ok(db.rewards.every((reward) => reward.status === "AVAILABLE"));
});

test("preserves the approved financial reward terms", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx);
  const reward = result.rewards[0].reward;

  assert.equal(reward.discountPercent, 20);
  assert.equal(reward.maximumDiscount, 40000);
  assert.equal(reward.minimumPurchase, 60000);
  assert.equal(reward.protectTechnicianCommissions, true);
  assert.equal(reward.validityDays, 60);
  assert.equal(reward.requiredStamps, 5);
});

test("calculates the original reward expiration", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx);

  assert.equal(
    result.rewards[0].reward.expiresAt.toISOString(),
    "2027-01-24T15:00:00.000Z",
  );
});

test("uses current configuration for newly issued rewards", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    program: {
      ...program,
      version: 2,
      rewardDiscountPercent: 15,
      rewardMaximumDiscount: 30000,
    },
  });

  const reward = result.rewards[0].reward;

  assert.equal(reward.programVersion, 2);
  assert.equal(reward.discountPercent, 15);
  assert.equal(reward.maximumDiscount, 30000);
});

test("supports a configurable stamp threshold", async () => {
  const db = createMockTransaction({
    stamps: createStamps(7),
  });

  const result = await issue(db.tx, {
    program: {
      ...program,
      stampsRequired: 3,
    },
  });

  assert.equal(result.issuedRewardCount, 2);
  assert.equal(result.consumedStampCount, 6);
  assert.equal(result.remainingAvailableStamps, 1);
});

test("creates five consumption audits and one issuance audit per reward", async () => {
  const db = createMockTransaction({
    stamps: createStamps(10),
  });

  await issue(db.tx);

  assert.equal(db.audits.length, 12);

  assert.equal(
    db.audits.filter((audit) => audit.action === "STAMP_CONSUMED").length,
    10,
  );

  assert.equal(
    db.audits.filter((audit) => audit.action === "REWARD_ISSUED").length,
    2,
  );
});

test("creates the issuance audit after consuming stamps", async () => {
  const db = createMockTransaction();

  await issue(db.tx);

  assert.ok(
    db.calls.indexOf("CREATE_REWARD") < db.calls.indexOf("CONSUME_STAMPS"),
  );

  assert.ok(
    db.calls.lastIndexOf("AUDIT:STAMP_CONSUMED") <
      db.calls.indexOf("AUDIT:REWARD_ISSUED"),
  );
});

test("supports automatic reward issuance without a staff actor", async () => {
  const db = createMockTransaction();

  await issue(db.tx, {
    actorUserId: null,
  });

  assert.ok(db.audits.every((audit) => audit.actorUserId === null));
});

test("repeated issuance does not create additional rewards", async () => {
  const db = createMockTransaction();

  const first = await issue(db.tx);
  const second = await issue(db.tx);

  assert.equal(first.issuedRewardCount, 1);
  assert.equal(second.issuedRewardCount, 0);
  assert.equal(second.remainingAvailableStamps, 0);
  assert.equal(db.rewards.length, 1);
  assert.equal(db.audits.length, 6);
});

test("ignores previously consumed stamps", async () => {
  const db = createMockTransaction({
    stamps: [
      ...createStamps(4),
      createStamp(5, {
        status: "CONSUMED",
        rewardId: 900,
        consumedAt: now,
      }),
    ],
  });

  const result = await issue(db.tx);

  assert.equal(result.issuedRewardCount, 0);
  assert.equal(result.remainingAvailableStamps, 4);
});

test("ignores expired stamps", async () => {
  const db = createMockTransaction({
    stamps: [
      ...createStamps(4),
      createStamp(5, {
        status: "EXPIRED",
        expiredAt: now,
      }),
    ],
  });

  const result = await issue(db.tx);

  assert.equal(result.issuedRewardCount, 0);
  assert.equal(result.remainingAvailableStamps, 4);
});

test("ignores reversed stamps", async () => {
  const db = createMockTransaction({
    stamps: [
      ...createStamps(4),
      createStamp(5, {
        status: "REVERSED",
        reversedAt: now,
      }),
    ],
  });

  const result = await issue(db.tx);

  assert.equal(result.issuedRewardCount, 0);
  assert.equal(result.remainingAvailableStamps, 4);
});

test("does not use stamps belonging to another member", async () => {
  const db = createMockTransaction({
    stamps: [
      ...createStamps(4),
      createStamp(5, {
        memberId: 2,
      }),
    ],
  });

  const result = await issue(db.tx);

  assert.equal(result.issuedRewardCount, 0);
  assert.equal(result.remainingAvailableStamps, 4);
});

test("does not issue rewards in DRAFT mode", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    program: {
      ...program,
      status: "DRAFT",
    },
  });

  assert.equal(result.status, "SKIPPED");
  assert.equal(result.reason, "PROGRAM_INACTIVE");
  assert.deepEqual(db.calls, []);
});

test("does not issue rewards in PAUSED mode", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    program: {
      ...program,
      status: "PAUSED",
      pausedAt: now,
    },
  });

  assert.equal(result.status, "SKIPPED");
  assert.equal(result.reason, "PROGRAM_PAUSED");
  assert.deepEqual(db.calls, []);
});

test("does not issue rewards to suspended members", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      status: "SUSPENDED",
    },
  });

  assert.equal(result.status, "SKIPPED");
  assert.equal(result.reason, "MEMBER_SUSPENDED");
  assert.deepEqual(db.calls, []);
});

test("does not issue rewards to unverified members", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      verifiedPhone: null,
    },
  });

  assert.equal(result.status, "SKIPPED");
  assert.equal(result.reason, "PHONE_NOT_VERIFIED");
  assert.deepEqual(db.calls, []);
});

test("requires acceptance of membership terms", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      termsAcceptedAt: null,
    },
  });

  assert.equal(result.status, "SKIPPED");
  assert.equal(result.reason, "CONSENT_REQUIRED");
  assert.deepEqual(db.calls, []);
});

test("expires inactive stamps before issuing rewards", async () => {
  const lastVisit = new Date("2025-11-25T15:00:00.000Z");

  const oldStamps = createStamps(5).map((stamp, index) => {
    const earnedAt = new Date(Date.UTC(2025, 10, index + 1, 15));

    return {
      ...stamp,
      earnedAt,
      issuedAt: earnedAt,
      visitDate: earnedAt.toISOString().slice(0, 10),
    };
  });

  const db = createMockTransaction({
    stamps: oldStamps,
  });

  const result = await issue(db.tx, {
    member: {
      ...member,
      lastQualifyingVisitAt: lastVisit,
    },
  });

  assert.equal(result.issuedRewardCount, 0);
  assert.equal(result.remainingAvailableStamps, 0);

  assert.deepEqual(result.expiredStampIds, [1, 2, 3, 4, 5]);

  assert.ok(db.stamps.every((stamp) => stamp.status === "EXPIRED"));

  assert.equal(
    db.audits.filter((audit) => audit.action === "STAMP_EXPIRED").length,
    5,
  );
});

test("rejects an invalid program configuration", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        program: {
          ...program,
          stampsRequired: 0,
        },
      }),
    /LOYALTY_INVALID_PROGRAM_CONFIGURATION/,
  );

  assert.deepEqual(db.calls, []);
});

test("rejects invalid program launch timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        program: {
          ...program,
          launchedAt: null,
        },
      }),
    /LOYALTY_INVALID_PROGRAM_LIFECYCLE/,
  );
});

test("rejects invalid issuance timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_ISSUANCE_TIMESTAMP/,
  );
});

test("rejects invalid membership identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        member: {
          ...member,
          id: 0,
        },
      }),
    /LOYALTY_INVALID_MEMBER_ID/,
  );
});

test("rejects invalid actor identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        actorUserId: -1,
      }),
    /LOYALTY_INVALID_ACTOR_ID/,
  );
});

test("rejects inconsistent duplicate visit dates", async () => {
  const stamps = createStamps(5);

  stamps[4].visitDate = stamps[0].visitDate;

  const db = createMockTransaction({
    stamps,
  });

  await assert.rejects(
    () => issue(db.tx),
    /LOYALTY_MILESTONE_PREPARATION:REQUIRES_OWNER_REVIEW/,
  );

  assert.equal(db.rewards.length, 0);
});

test("rejects a reward already associated with the same stamp set", async () => {
  const db = createMockTransaction({
    rewards: [
      createExistingReward({
        idempotencyKey: "loyalty-milestone:1:1-2-3-4-5",
      }),
    ],
  });

  await assert.rejects(
    () => issue(db.tx),
    /LOYALTY_MILESTONE_REISSUANCE_CONFLICT/,
  );

  assert.equal(db.rewards.length, 1);

  assert.equal(db.calls.includes("CONSUME_STAMPS"), false);
});

test("propagates reward creation failures", async () => {
  const db = createMockTransaction({
    failRewardCreationAt: 1,
  });

  await assert.rejects(() => issue(db.tx), /Simulated reward creation failure/);

  assert.equal(db.calls.includes("CONSUME_STAMPS"), false);
});

test("propagates failures during a second reward issuance", async () => {
  const db = createMockTransaction({
    stamps: createStamps(10),
    failRewardCreationAt: 2,
  });

  await assert.rejects(() => issue(db.tx), /Simulated reward creation failure/);

  // The mock does not implement rollback.
  // A real transaction must roll back both rewards.
  assert.equal(db.calls.filter((call) => call === "CREATE_REWARD").length, 2);
});

test("propagates stamp consumption conflicts", async () => {
  const db = createMockTransaction({
    failConsumption: true,
  });

  await assert.rejects(
    () => issue(db.tx),
    /LOYALTY_STAMP_CONSUMPTION_CONFLICT/,
  );

  assert.equal(db.calls.includes("AUDIT:REWARD_ISSUED"), false);
});

test("propagates stamp consumption audit failures", async () => {
  const db = createMockTransaction({
    failAuditAction: "STAMP_CONSUMED",
  });

  await assert.rejects(() => issue(db.tx), /Simulated audit creation failure/);

  assert.equal(db.calls.includes("AUDIT:REWARD_ISSUED"), false);
});

test("propagates reward issuance audit failures", async () => {
  const db = createMockTransaction({
    failAuditAction: "REWARD_ISSUED",
  });

  await assert.rejects(() => issue(db.tx), /Simulated audit creation failure/);
});

test("rejects an inconsistent final stamp balance", async () => {
  const db = createMockTransaction({
    incorrectFinalBalance: 1,
  });

  await assert.rejects(
    () => issue(db.tx),
    /LOYALTY_FINAL_STAMP_BALANCE_MISMATCH/,
  );
});

test("does not mutate the supplied program or membership", async () => {
  const original = JSON.stringify({
    program,
    member,
  });

  const db = createMockTransaction();

  await issue(db.tx);

  assert.equal(
    JSON.stringify({
      program,
      member,
    }),
    original,
  );
});
