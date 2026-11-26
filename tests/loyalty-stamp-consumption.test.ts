import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyReward,
  LoyaltyStamp,
  LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  consumeLoyaltyRewardStamps,
  type LoyaltyStampConsumptionInput,
} from "../src/lib/loyalty/stamp-consumption";

import type { LoyaltyRewardIssue } from "../src/lib/loyalty/reward-issuance";

const now = new Date("2026-11-25T15:00:00.000Z");

const issue: LoyaltyRewardIssue = {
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

function createReward(
  preparedIssue = issue,
  changes: Partial<LoyaltyReward> = {},
): LoyaltyReward {
  const { stampIds, ...data } = preparedIssue;

  assert.equal(stampIds.length, preparedIssue.requiredStamps);

  return {
    ...data,
    id: 200,
    redeemedAt: null,
    expiredAt: null,
    revokedAt: null,
    reason: null,
    createdAt: now,
    updatedAt: now,
    ...changes,
  };
}

const reward = createReward();

function stamp(id: number, changes: Partial<LoyaltyStamp> = {}): LoyaltyStamp {
  const earnedAt = new Date(Date.UTC(2026, 10, id + 10, 15));

  return {
    id,
    memberId: 1,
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

const fiveStamps = [stamp(1), stamp(2), stamp(3), stamp(4), stamp(5)];

const validInput: LoyaltyStampConsumptionInput = {
  reward,
  issue,
  consumedAt: now,
  actorUserId: 1,
};

type MockOptions = {
  stamps?: LoyaltyStamp[];
  storedReward?: LoyaltyReward | null;
  updateCount?: number;
  finalLinkedCount?: number;
  failUpdate?: boolean;
  failAuditAt?: number;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const stamps = (options.stamps ?? fiveStamps).map((item) => ({ ...item }));

  const storedReward =
    options.storedReward === undefined ? reward : options.storedReward;

  const audits: LoyaltyAuditLog[] = [];

  const tx = {
    loyaltyReward: {
      findUnique: async (args: {
        where: {
          id: number;
        };
      }) => {
        calls.push("FIND_REWARD");

        return storedReward?.id === args.where.id ? storedReward : null;
      },
    },

    loyaltyStamp: {
      count: async (args: {
        where: {
          rewardId: number;
          memberId?: number;
          status?: string;
        };
      }) => {
        calls.push(
          args.where.status ? "COUNT_CONSUMED_STAMPS" : "COUNT_LINKED_STAMPS",
        );

        if (
          args.where.status === "CONSUMED" &&
          options.finalLinkedCount !== undefined
        ) {
          return options.finalLinkedCount;
        }

        return stamps.filter(
          (item) =>
            item.rewardId === args.where.rewardId &&
            (args.where.memberId === undefined ||
              item.memberId === args.where.memberId) &&
            (args.where.status === undefined ||
              item.status === args.where.status),
        ).length;
      },

      findMany: async (args: {
        where: {
          id: {
            in: number[];
          };
          memberId: number;
        };
      }) => {
        calls.push("FIND_SELECTED_STAMPS");

        return stamps
          .filter(
            (item) =>
              args.where.id.in.includes(item.id) &&
              item.memberId === args.where.memberId,
          )
          .sort((first, second) => first.id - second.id);
      },

      updateMany: async (args: {
        where: {
          id: {
            in: number[];
          };
          memberId: number;
          status: string;
          rewardId: null;
          consumedAt: null;
          expiredAt: null;
          reversedAt: null;
        };

        data: {
          status: "CONSUMED";
          rewardId: number;
          consumedAt: Date;
        };
      }) => {
        calls.push("CONSUME_STAMPS");

        if (options.failUpdate) {
          throw new Error("Simulated stamp update failure");
        }

        if (options.updateCount !== undefined) {
          return {
            count: options.updateCount,
          };
        }

        const selected = stamps.filter(
          (item) =>
            args.where.id.in.includes(item.id) &&
            item.memberId === args.where.memberId &&
            item.status === args.where.status &&
            item.rewardId === null &&
            item.consumedAt === null &&
            item.expiredAt === null &&
            item.reversedAt === null,
        );

        for (const item of selected) {
          Object.assign(item, args.data);
        }

        return {
          count: selected.length,
        };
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
            (item) => item.idempotencyKey === args.where.idempotencyKey,
          ) ?? null
        );
      },

      create: async (args: { data: Record<string, unknown> }) => {
        calls.push("CREATE_AUDIT");

        if (options.failAuditAt === audits.length + 1) {
          throw new Error("Simulated audit failure");
        }

        const record = {
          ...args.data,
          id: audits.length + 1,
          createdAt: now,
        } as unknown as LoyaltyAuditLog;

        audits.push(record);

        return record;
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    stamps,
    audits,
  };
}

function consume(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyStampConsumptionInput> = {},
) {
  return consumeLoyaltyRewardStamps(tx, {
    ...validInput,
    ...changes,
  });
}

test("consumes all five selected stamps", async () => {
  const db = createMockTransaction();

  const result = await consume(db.tx);

  assert.equal(result.rewardId, 200);
  assert.equal(result.memberId, 1);
  assert.equal(result.consumedCount, 5);

  assert.deepEqual(result.consumedStampIds, [1, 2, 3, 4, 5]);
});

test("links every consumed stamp to the issued reward", async () => {
  const db = createMockTransaction();

  await consume(db.tx);

  assert.ok(
    db.stamps.every(
      (item) => item.status === "CONSUMED" && item.rewardId === reward.id,
    ),
  );
});

test("preserves the stamp consumption timestamp", async () => {
  const db = createMockTransaction();

  await consume(db.tx);

  assert.ok(
    db.stamps.every((item) => item.consumedAt?.getTime() === now.getTime()),
  );
});

test("creates one audit event per consumed stamp", async () => {
  const db = createMockTransaction();

  await consume(db.tx);

  assert.equal(db.audits.length, 5);

  assert.ok(
    db.audits.every(
      (item) =>
        item.action === "STAMP_CONSUMED" &&
        item.memberId === reward.memberId &&
        item.actorUserId === 1,
    ),
  );
});

test("generates deterministic stamp consumption audit keys", async () => {
  const db = createMockTransaction();

  await consume(db.tx);

  assert.deepEqual(
    db.audits.map((item) => item.idempotencyKey),
    [
      "loyalty-audit:stamp-consumed:200:1",
      "loyalty-audit:stamp-consumed:200:2",
      "loyalty-audit:stamp-consumed:200:3",
      "loyalty-audit:stamp-consumed:200:4",
      "loyalty-audit:stamp-consumed:200:5",
    ],
  );
});

test("preserves original stamp financial snapshots", async () => {
  const db = createMockTransaction();

  await consume(db.tx);

  assert.ok(
    db.stamps.every(
      (item) =>
        item.qualifyingAmount === 60000 &&
        item.minimumQualifyingPurchase === 60000 &&
        item.programVersion === 1,
    ),
  );
});

test("does not consume additional unselected stamps", async () => {
  const db = createMockTransaction({
    stamps: [...fiveStamps, stamp(6), stamp(7)],
  });

  await consume(db.tx);

  assert.equal(
    db.stamps.filter((item) => item.status === "AVAILABLE").length,
    2,
  );
});

test("does not consume another member's stamps", async () => {
  const db = createMockTransaction({
    stamps: [...fiveStamps, stamp(6, { memberId: 2 })],
  });

  await consume(db.tx);

  assert.equal(db.stamps.find((item) => item.id === 6)?.status, "AVAILABLE");
});

test("supports reordered prepared stamp identifiers", async () => {
  const db = createMockTransaction();

  const result = await consume(db.tx, {
    issue: {
      ...issue,
      stampIds: [5, 2, 1, 4, 3],
    },
  });

  assert.deepEqual(result.consumedStampIds, [1, 2, 3, 4, 5]);
});

test("supports automatic issuance without a staff actor", async () => {
  const db = createMockTransaction();

  await consume(db.tx, {
    actorUserId: null,
  });

  assert.ok(db.audits.every((item) => item.actorUserId === null));
});

test("rejects missing selected stamps", async () => {
  const db = createMockTransaction({
    stamps: fiveStamps.slice(0, 4),
  });

  await assert.rejects(() => consume(db.tx), /LOYALTY_REWARD_STAMPS_NOT_FOUND/);

  assert.equal(db.calls.includes("CONSUME_STAMPS"), false);
});

test("rejects selected stamps belonging to another member", async () => {
  const db = createMockTransaction({
    stamps: [...fiveStamps.slice(0, 4), stamp(5, { memberId: 2 })],
  });

  await assert.rejects(() => consume(db.tx), /LOYALTY_REWARD_STAMPS_NOT_FOUND/);

  assert.equal(db.audits.length, 0);
});

test("rejects stamps already consumed by another reward", async () => {
  const db = createMockTransaction({
    stamps: [
      stamp(1, {
        status: "CONSUMED",
        rewardId: 999,
        consumedAt: now,
      }),
      ...fiveStamps.slice(1),
    ],
  });

  await assert.rejects(() => consume(db.tx), /LOYALTY_STAMP_NOT_AVAILABLE/);
});

test("rejects expired stamps", async () => {
  const db = createMockTransaction({
    stamps: [
      stamp(1, {
        status: "EXPIRED",
        expiredAt: now,
      }),
      ...fiveStamps.slice(1),
    ],
  });

  await assert.rejects(() => consume(db.tx), /LOYALTY_STAMP_NOT_AVAILABLE/);
});

test("rejects reversed stamps", async () => {
  const db = createMockTransaction({
    stamps: [
      stamp(1, {
        status: "REVERSED",
        reversedAt: now,
      }),
      ...fiveStamps.slice(1),
    ],
  });

  await assert.rejects(() => consume(db.tx), /LOYALTY_STAMP_NOT_AVAILABLE/);
});

test("rejects inconsistent available stamps with reward links", async () => {
  const db = createMockTransaction({
    stamps: [
      stamp(1, {
        rewardId: 999,
      }),
      ...fiveStamps.slice(1),
    ],
  });

  await assert.rejects(() => consume(db.tx), /LOYALTY_STAMP_NOT_AVAILABLE/);
});

test("rejects duplicate qualifying visit dates", async () => {
  const db = createMockTransaction({
    stamps: [
      ...fiveStamps.slice(0, 4),
      stamp(5, {
        visitDate: fiveStamps[0].visitDate,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_DUPLICATE_REWARD_VISIT_DATE/,
  );

  assert.equal(db.calls.includes("CONSUME_STAMPS"), false);
});

test("rejects stamps earned after the reward", async () => {
  const future = new Date("2026-11-26T15:00:00.000Z");

  const db = createMockTransaction({
    stamps: [
      ...fiveStamps.slice(0, 4),
      stamp(5, {
        earnedAt: future,
        issuedAt: future,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYTY_INVALID_CONSUMED_STAMP_TIMESTAMP|LOYALTY_INVALID_CONSUMED_STAMP_TIMESTAMP/,
  );
});

test("rejects stamps issued before they were earned", async () => {
  const db = createMockTransaction({
    stamps: [
      stamp(1, {
        issuedAt: new Date("2026-11-01T15:00:00.000Z"),
      }),
      ...fiveStamps.slice(1),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_INVALID_CONSUMED_STAMP_TIMESTAMP/,
  );
});

test("rejects missing persisted rewards", async () => {
  const db = createMockTransaction({
    storedReward: null,
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_PERSISTED_REWARD_MISMATCH/,
  );
});

test("rejects conflicting persisted reward terms", async () => {
  const db = createMockTransaction({
    storedReward: {
      ...reward,
      maximumDiscount: 30000,
    },
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_PERSISTED_REWARD_MISMATCH/,
  );
});

test("rejects rewards that already have linked stamps", async () => {
  const db = createMockTransaction({
    stamps: [
      ...fiveStamps,
      stamp(6, {
        status: "CONSUMED",
        rewardId: reward.id,
        consumedAt: now,
      }),
    ],
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REWARD_ALREADY_HAS_STAMPS/,
  );
});

test("prevents repeated consumption of the same reward", async () => {
  const db = createMockTransaction();

  await consume(db.tx);

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REWARD_ALREADY_HAS_STAMPS/,
  );

  assert.equal(db.audits.length, 5);
});

test("rejects redeemed rewards", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        reward: {
          ...reward,
          status: "REDEEMED",
          redeemedAt: now,
        },
      }),
    /LOYALTY_REWARD_NOT_AVAILABLE_FOR_CONSUMPTION/,
  );

  assert.deepEqual(db.calls, []);
});

test("rejects expired rewards", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        reward: {
          ...reward,
          status: "EXPIRED",
          expiredAt: reward.expiresAt,
        },
      }),
    /LOYALTY_REWARD_NOT_AVAILABLE_FOR_CONSUMPTION/,
  );
});

test("rejects revoked rewards", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        reward: {
          ...reward,
          status: "REVOKED",
          revokedAt: now,
        },
      }),
    /LOYALTY_REWARD_NOT_AVAILABLE_FOR_CONSUMPTION/,
  );
});

test("rejects welcome reward stamp consumption", async () => {
  const welcomeIssue: LoyaltyRewardIssue = {
    ...issue,
    type: "WELCOME",
    discountPercent: 10,
    maximumDiscount: 20000,
    protectTechnicianCommissions: false,
    requiredStamps: 0,
    stampIds: [],
    validityDays: 30,
    expiresAt: new Date("2026-12-25T15:00:00.000Z"),
    idempotencyKey: "loyalty-welcome:1",
  };

  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        issue: welcomeIssue,
        reward: createReward(welcomeIssue),
      }),
    /LOYALTY_REWARD_DOES_NOT_REQUIRE_STAMPS/,
  );
});

test("rejects mismatched prepared reward terms", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        issue: {
          ...issue,
          maximumDiscount: 30000,
        },
      }),
    /LOYALTY_REWARD_ISSUE_MISMATCH/,
  );

  assert.deepEqual(db.calls, []);
});

test("rejects invalid reward identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        reward: {
          ...reward,
          id: 0,
        },
      }),
    /LOYALTY_INVALID_REWARD_ID/,
  );
});

test("rejects invalid audit actor identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        actorUserId: -1,
      }),
    /LOYALTY_INVALID_ACTOR_ID/,
  );
});

test("rejects consumption before reward issuance", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        consumedAt: new Date(now.getTime() - 1),
      }),
    /LOYALTY_INVALID_STAMP_CONSUMPTION_TIME/,
  );
});

test("rejects consumption at the reward expiration deadline", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        consumedAt: reward.expiresAt,
      }),
    /LOYALTY_INVALID_STAMP_CONSUMPTION_TIME/,
  );
});

test("rejects invalid consumption timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      consume(db.tx, {
        consumedAt: new Date("invalid"),
      }),
    /LOYALTY_INVALID_STAMP_CONSUMPTION_TIME/,
  );
});

test("rejects incomplete bulk stamp updates", async () => {
  const db = createMockTransaction({
    updateCount: 4,
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_STAMP_CONSUMPTION_CONFLICT/,
  );

  assert.equal(db.audits.length, 0);
});

test("rejects incorrect final linked stamp counts", async () => {
  const db = createMockTransaction({
    finalLinkedCount: 4,
  });

  await assert.rejects(
    () => consume(db.tx),
    /LOYALTY_REWARD_STAMP_COUNT_MISMATCH/,
  );
});

test("propagates database stamp update failures", async () => {
  const db = createMockTransaction({
    failUpdate: true,
  });

  await assert.rejects(() => consume(db.tx), /Simulated stamp update failure/);

  assert.equal(db.audits.length, 0);
});

test("propagates audit failures to the surrounding transaction", async () => {
  const db = createMockTransaction({
    failAuditAt: 3,
  });

  await assert.rejects(() => consume(db.tx), /Simulated audit failure/);

  assert.equal(db.calls.includes("COUNT_CONSUMED_STAMPS"), false);
});

test("validates all stamps before performing the bulk update", async () => {
  const db = createMockTransaction({
    stamps: [
      ...fiveStamps.slice(0, 4),
      stamp(5, {
        status: "REVERSED",
        reversedAt: now,
      }),
    ],
  });

  await assert.rejects(() => consume(db.tx), /LOYALTY_STAMP_NOT_AVAILABLE/);

  assert.equal(db.calls.includes("CONSUME_STAMPS"), false);

  assert.equal(db.audits.length, 0);
});

test("verifies the final stamp count after audit creation", async () => {
  const db = createMockTransaction();

  await consume(db.tx);

  assert.ok(
    db.calls.lastIndexOf("CREATE_AUDIT") <
      db.calls.indexOf("COUNT_CONSUMED_STAMPS"),
  );
});

test("does not mutate the original prepared reward or stamp fixtures", async () => {
  const original = JSON.stringify({
    issue,
    reward,
    fiveStamps,
  });

  const db = createMockTransaction();

  await consume(db.tx);

  assert.equal(
    JSON.stringify({
      issue,
      reward,
      fiveStamps,
    }),
    original,
  );
});
