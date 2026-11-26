import assert from "node:assert/strict";
import { test } from "node:test";

import {
  Prisma,
  type LoyaltyStamp,
  type LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  reverseLoyaltyStamp,
  getLoyaltyStampReversalAuditKey,
  type LoyaltyStampReversalInput,
} from "../src/lib/loyalty/stamp-reversal";

const earnedAt = new Date("2026-11-20T15:00:00.000Z");
const consumedAt = new Date("2026-11-22T15:00:00.000Z");
const now = new Date("2026-11-25T15:00:00.000Z");

function createStamp(changes: Partial<LoyaltyStamp> = {}): LoyaltyStamp {
  return {
    id: 10,
    memberId: 1,
    saleId: 500,
    rewardId: null,

    status: "AVAILABLE",
    source: "CHECKOUT",

    visitDate: "2026-11-20",

    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,

    earnedAt,
    issuedAt: earnedAt,

    consumedAt: null,
    expiredAt: null,
    reversedAt: null,

    reason: null,

    idempotencyKey: "loyalty-stamp:checkout:1:500",

    createdAt: earnedAt,
    updatedAt: earnedAt,

    ...changes,
  };
}

function consumedStamp(changes: Partial<LoyaltyStamp> = {}): LoyaltyStamp {
  return createStamp({
    status: "CONSUMED",
    rewardId: 100,
    consumedAt,
    ...changes,
  });
}

function expiredStamp(changes: Partial<LoyaltyStamp> = {}): LoyaltyStamp {
  return createStamp({
    status: "EXPIRED",
    expiredAt: consumedAt,
    reason: "INACTIVITY_EXPIRATION",
    ...changes,
  });
}

type MockOptions = {
  stamps?: LoyaltyStamp[];
  audits?: LoyaltyAuditLog[];

  failRead?: boolean;
  failUpdate?: boolean;
  failAuditWrite?: boolean;

  updateConflict?: boolean;
  skipUpdate?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const stamps = structuredClone(options.stamps ?? [createStamp()]);

  const audits = structuredClone(options.audits ?? []);

  const tx = {
    loyaltyStamp: {
      findUnique: async (args: {
        where: {
          memberId_saleId: {
            memberId: number;
            saleId: number;
          };
        };
      }) => {
        calls.push("FIND_STAMP");

        if (options.failRead) {
          throw new Error("Simulated stamp read failure");
        }

        const identity = args.where.memberId_saleId;

        return structuredClone(
          stamps.find(
            (stamp) =>
              stamp.memberId === identity.memberId &&
              stamp.saleId === identity.saleId,
          ) ?? null,
        );
      },

      updateMany: async (args: {
        where: {
          id: number;
          memberId: number;
          saleId: number;
          status: string;

          rewardId: number | null;
          consumedAt: Date | null;
          expiredAt: Date | null;
          reversedAt: null;
        };

        data: Partial<LoyaltyStamp>;
      }) => {
        calls.push("UPDATE_STAMP");

        if (options.failUpdate) {
          throw new Error("Simulated stamp update failure");
        }

        if (options.updateConflict) {
          return { count: 0 };
        }

        const where = args.where;

        const records = stamps.filter(
          (stamp) =>
            stamp.id === where.id &&
            stamp.memberId === where.memberId &&
            stamp.saleId === where.saleId &&
            stamp.status === where.status &&
            stamp.rewardId === where.rewardId &&
            (stamp.consumedAt?.getTime() ?? null) ===
              (where.consumedAt?.getTime() ?? null) &&
            (stamp.expiredAt?.getTime() ?? null) ===
              (where.expiredAt?.getTime() ?? null) &&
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
    },

    loyaltyAuditLog: {
      findUnique: async (args: {
        where: {
          idempotencyKey: string;
        };
      }) => {
        calls.push("FIND_AUDIT");

        return structuredClone(
          audits.find(
            (audit) => audit.idempotencyKey === args.where.idempotencyKey,
          ) ?? null,
        );
      },

      create: async (args: { data: Record<string, unknown> }) => {
        calls.push("CREATE_AUDIT");

        if (options.failAuditWrite) {
          throw new Error("Simulated stamp reversal audit failure");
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
    audits,
  };
}

const validInput: LoyaltyStampReversalInput = {
  memberId: 1,
  saleId: 500,

  correctedEligibleAmount: 50000,
  fullyRefunded: false,

  reason: "Partial refund",
  actorUserId: 7,

  programVersion: 1,
  now,
};

function reverse(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyStampReversalInput> = {},
) {
  return reverseLoyaltyStamp(tx, {
    ...validInput,
    ...changes,
  });
}

// Qualification preservation.

test("handles sales without stamps", async () => {
  const db = createMockTransaction({
    stamps: [],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "NOT_FOUND");
  assert.equal(result.stamp, null);
  assert.equal(result.associatedRewardId, null);
  assert.equal(result.rewardEvaluationRequired, false);

  assert.equal(db.audits.length, 0);
  assert.ok(!db.calls.includes("UPDATE_STAMP"));
});

test("preserves stamps above the original minimum", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 80000,
  });

  assert.equal(result.status, "PRESERVED");
  assert.equal(result.stamp?.status, "AVAILABLE");
  assert.equal(db.audits.length, 0);
});

test("preserves stamps at the exact original minimum", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 60000,
  });

  assert.equal(result.status, "PRESERVED");
  assert.ok(!db.calls.includes("UPDATE_STAMP"));
});

test("uses the original stamp qualification minimum", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp({
        minimumQualifyingPurchase: 50000,
      }),
    ],
  });

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 55000,
    programVersion: 2,
  });

  assert.equal(result.status, "PRESERVED");
  assert.equal(result.stamp?.minimumQualifyingPurchase, 50000);
});

// Successful stamp reversals.

test("reverses available stamps below the qualifying minimum", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx);

  assert.equal(result.status, "REVERSED");
  assert.equal(result.stamp?.status, "REVERSED");
  assert.equal(db.stamps[0].status, "REVERSED");
  assert.equal(result.rewardEvaluationRequired, false);
});

test("reverses stamps after a full refund", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 0,
    fullyRefunded: true,
    reason: "Full refund",
  });

  assert.equal(result.status, "REVERSED");
  assert.equal(result.stamp?.reason, "Full refund");
});

test("reverses consumed stamps and requests reward evaluation", async () => {
  const db = createMockTransaction({
    stamps: [consumedStamp()],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "REVERSED");
  assert.equal(result.associatedRewardId, 100);
  assert.equal(result.rewardEvaluationRequired, true);

  assert.equal(result.stamp?.rewardId, 100);

  assert.deepEqual(result.stamp?.consumedAt, consumedAt);
});

test("preserves consumed stamps when corrected revenue qualifies", async () => {
  const db = createMockTransaction({
    stamps: [consumedStamp()],
  });

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 80000,
  });

  assert.equal(result.status, "PRESERVED");
  assert.equal(result.stamp?.status, "CONSUMED");
  assert.equal(result.associatedRewardId, 100);
  assert.equal(result.rewardEvaluationRequired, false);
});

test("reverses expired stamps without removing expiration history", async () => {
  const db = createMockTransaction({
    stamps: [expiredStamp()],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "REVERSED");

  assert.deepEqual(result.stamp?.expiredAt, consumedAt);

  assert.equal(result.rewardEvaluationRequired, false);
});

test("supports historical stamp reversals", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp({
        source: "HISTORICAL_IMPORT",
        idempotencyKey: "historical-stamp:1:500",
      }),
    ],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "REVERSED");
  assert.equal(result.stamp?.source, "HISTORICAL_IMPORT");
});

test("supports manual stamp reversals associated with a sale", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp({
        source: "MANUAL_ADJUSTMENT",
        idempotencyKey: "manual-stamp:1:500",
      }),
    ],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "REVERSED");
  assert.equal(result.stamp?.source, "MANUAL_ADJUSTMENT");
});

test("preserves the original stamp financial snapshot", async () => {
  const original = createStamp();

  const db = createMockTransaction({
    stamps: [original],
  });

  const result = await reverse(db.tx);

  assert.deepEqual(result.stamp, {
    ...original,

    status: "REVERSED",
    reversedAt: now,
    reason: "Partial refund",
    updatedAt: now,
  });
});

test("preserves original reward links and consumption history", async () => {
  const original = consumedStamp();

  const db = createMockTransaction({
    stamps: [original],
  });

  const result = await reverse(db.tx);

  assert.deepEqual(result.stamp, {
    ...original,

    status: "REVERSED",
    reversedAt: now,
    reason: "Partial refund",
    updatedAt: now,
  });
});

test("normalizes surrounding whitespace in reversal reasons", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    reason: "  Partial refund  ",
  });

  assert.equal(result.stamp?.reason, "Partial refund");
  assert.equal(db.audits[0].reason, "Partial refund");
});

test("does not reverse another member's stamp", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp(),

      createStamp({
        id: 11,
        memberId: 2,
        idempotencyKey: "loyalty-stamp:checkout:2:500",
      }),
    ],
  });

  await reverse(db.tx);

  assert.equal(db.stamps[0].status, "REVERSED");
  assert.equal(db.stamps[1].status, "AVAILABLE");
});

test("does not reverse stamps belonging to other sales", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp(),

      createStamp({
        id: 11,
        saleId: 501,
        idempotencyKey: "loyalty-stamp:checkout:1:501",
      }),
    ],
  });

  await reverse(db.tx);

  assert.equal(db.stamps[0].status, "REVERSED");
  assert.equal(db.stamps[1].status, "AVAILABLE");
});

// Immutable audit history.

test("generates a deterministic stamp reversal audit key", () => {
  assert.equal(
    getLoyaltyStampReversalAuditKey(10),
    "loyalty-audit:stamp-reversed:10",
  );
});

test("rejects invalid stamp audit identifiers", () => {
  for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => getLoyaltyStampReversalAuditKey(id),
      /LOYALTY_INVALID_STAMP_ID/,
    );
  }
});

test("creates an immutable stamp reversal audit", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  assert.equal(db.audits.length, 1);

  const audit = db.audits[0];

  assert.equal(audit.action, "STAMP_REVERSED");
  assert.equal(audit.entityType, "LoyaltyStamp");
  assert.equal(audit.entityId, 10);
  assert.equal(audit.memberId, 1);
  assert.equal(audit.actorUserId, 7);
});

test("records original and corrected qualification amounts", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  assert.deepEqual(db.audits[0].previousState, {
    status: "AVAILABLE",
    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,
    rewardId: null,
    consumedAt: null,
    expiredAt: null,
    reversedAt: null,
  });

  assert.deepEqual(db.audits[0].newState, {
    status: "REVERSED",
    correctedEligibleAmount: 50000,
    fullyRefunded: false,
    rewardId: null,
    reversedAt: now.toISOString(),
  });
});

test("preserves original reward consumption in the audit", async () => {
  const db = createMockTransaction({
    stamps: [consumedStamp()],
  });

  await reverse(db.tx);

  assert.deepEqual(db.audits[0].previousState, {
    status: "CONSUMED",
    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,
    rewardId: 100,
    consumedAt: consumedAt.toISOString(),
    expiredAt: null,
    reversedAt: null,
  });
});

test("preserves original and current program versions", async () => {
  const db = createMockTransaction();

  await reverse(db.tx, {
    programVersion: 2,
  });

  assert.equal(db.audits[0].programVersion, 2);
  assert.equal(db.stamps[0].programVersion, 1);

  assert.deepEqual(db.audits[0].metadata, {
    saleId: 500,
    visitDate: "2026-11-20",
    source: "CHECKOUT",
    originalProgramVersion: 1,
  });
});

test("updates the stamp before recording its reversal audit", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  assert.ok(db.calls.indexOf("UPDATE_STAMP") >= 0);

  assert.ok(
    db.calls.indexOf("CREATE_AUDIT") > db.calls.indexOf("UPDATE_STAMP"),
  );
});

// Duplicate reversal protection.

test("repeated reversals preserve the original stamp", async () => {
  const db = createMockTransaction();

  const first = await reverse(db.tx);
  const second = await reverse(db.tx);

  assert.equal(first.status, "REVERSED");
  assert.equal(second.status, "ALREADY_REVERSED");

  assert.deepEqual(first.stamp, second.stamp);
  assert.equal(db.audits.length, 1);

  assert.equal(db.calls.filter((call) => call === "UPDATE_STAMP").length, 1);
});

test("repeated reversals do not overwrite the original reason", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  const result = await reverse(db.tx, {
    reason: "Different correction",
    now: new Date("2026-11-26T15:00:00.000Z"),
  });

  assert.equal(result.status, "ALREADY_REVERSED");
  assert.equal(result.stamp?.reason, "Partial refund");
  assert.deepEqual(result.stamp?.reversedAt, now);
});

test("does not automatically reactivate reversed stamps", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 100000,
  });

  assert.equal(result.status, "ALREADY_REVERSED");
  assert.equal(result.stamp?.status, "REVERSED");
});

test("repeated consumed stamp reversals do not request another reward adjustment", async () => {
  const db = createMockTransaction({
    stamps: [consumedStamp()],
  });

  const first = await reverse(db.tx);
  const second = await reverse(db.tx);

  assert.equal(first.rewardEvaluationRequired, true);
  assert.equal(second.rewardEvaluationRequired, false);
  assert.equal(second.associatedRewardId, 100);

  assert.equal(db.audits.length, 1);
});

test("rejects an unexpected duplicate reversal audit", async () => {
  const original = createMockTransaction();

  await reverse(original.tx);

  const db = createMockTransaction({
    audits: original.audits,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_STAMP_REVERSAL_AUDIT_CONFLICT/,
  );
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
      /LOYALTY_INVALID_STAMP_REVERSAL_IDENTITY/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid staff actor identifiers", async () => {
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
      /LOYALTY_INVALID_STAMP_REVERSAL_AMOUNT/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects full refunds with remaining eligible revenue", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      reverse(db.tx, {
        fullyRefunded: true,
        correctedEligibleAmount: 10000,
      }),
    /LOYALTY_INVALID_STAMP_REVERSAL_AMOUNT/,
  );
});

test("rejects empty or excessively long reversal reasons", async () => {
  const db = createMockTransaction();

  for (const reason of ["", "   ", "x".repeat(501)]) {
    await assert.rejects(
      () => reverse(db.tx, { reason }),
      /LOYALTY_INVALID_STAMP_REVERSAL_REASON/,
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
    /LOYALTY_INVALID_STAMP_REVERSAL_TIMESTAMP/,
  );
});

test("rejects reversals before original stamp issuance", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      reverse(db.tx, {
        now: new Date(earnedAt.getTime() - 1),
      }),
    /LOYALTY_INVALID_STAMP_REVERSAL_TIMESTAMP/,
  );
});

// Stored stamp lifecycle integrity.

test("rejects invalid original stamp qualifications", async () => {
  for (const changes of [
    { minimumQualifyingPurchase: 0 },
    { qualifyingAmount: 50000 },
    { programVersion: 0 },
  ]) {
    const db = createMockTransaction({
      stamps: [createStamp(changes)],
    });

    await assert.rejects(
      () => reverse(db.tx),
      /LOYALTY_INVALID_ORIGINAL_STAMP_QUALIFICATION/,
    );

    assert.ok(!db.calls.includes("UPDATE_STAMP"));
  }
});

test("rejects inconsistent available stamp lifecycle fields", async () => {
  for (const changes of [
    { rewardId: 100 },
    { consumedAt: now },
    { expiredAt: now },
    { reversedAt: now },
  ]) {
    const db = createMockTransaction({
      stamps: [createStamp(changes)],
    });

    await assert.rejects(
      () => reverse(db.tx),
      /LOYALTY_INCONSISTENT_AVAILABLE_STAMP/,
    );
  }
});

test("rejects consumed stamps without reward links", async () => {
  const db = createMockTransaction({
    stamps: [
      consumedStamp({
        rewardId: null,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_CONSUMED_STAMP/,
  );
});

test("rejects consumed stamps without consumption timestamps", async () => {
  const db = createMockTransaction({
    stamps: [
      consumedStamp({
        consumedAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_CONSUMED_STAMP/,
  );
});

test("rejects expired stamps without expiration timestamps", async () => {
  const db = createMockTransaction({
    stamps: [
      expiredStamp({
        expiredAt: null,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_EXPIRED_STAMP/,
  );
});

test("rejects expired stamps with reward links", async () => {
  const db = createMockTransaction({
    stamps: [
      expiredStamp({
        rewardId: 100,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_EXPIRED_STAMP/,
  );
});

test("rejects reversed stamps without reversal timestamps", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp({
        status: "REVERSED",
        reason: "Full refund",
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_REVERSED_STAMP/,
  );
});

test("rejects reversed stamps without reversal reasons", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp({
        status: "REVERSED",
        reversedAt: now,
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_REVERSED_STAMP/,
  );
});

test("rejects reversal timestamps preceding consumption", async () => {
  const db = createMockTransaction({
    stamps: [
      consumedStamp({
        status: "REVERSED",
        reversedAt: earnedAt,
        reason: "Full refund",
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_REVERSED_STAMP/,
  );
});

test("rejects invalid stored lifecycle timestamps", async () => {
  const db = createMockTransaction({
    stamps: [
      consumedStamp({
        consumedAt: new Date("invalid"),
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_STAMP_TIMESTAMPS/,
  );
});

test("rejects invalid stored reward identifiers", async () => {
  const db = createMockTransaction({
    stamps: [
      consumedStamp({
        rewardId: 0,
      }),
    ],
  });

  await assert.rejects(() => reverse(db.tx), /LOYALTY_INVALID_STAMP_REWARD_ID/);
});

// Database failure propagation.

test("propagates stamp read failures", async () => {
  const db = createMockTransaction({
    failRead: true,
  });

  await assert.rejects(() => reverse(db.tx), /Simulated stamp read failure/);
});

test("propagates stamp update failures", async () => {
  const db = createMockTransaction({
    failUpdate: true,
  });

  await assert.rejects(() => reverse(db.tx), /Simulated stamp update failure/);

  assert.equal(db.audits.length, 0);
});

test("rejects conditional stamp update conflicts", async () => {
  const db = createMockTransaction({
    updateConflict: true,
  });

  await assert.rejects(() => reverse(db.tx), /LOYALTY_STAMP_REVERSAL_CONFLICT/);

  assert.equal(db.stamps[0].status, "AVAILABLE");
  assert.equal(db.audits.length, 0);
});

test("verifies the final persisted stamp reversal", async () => {
  const db = createMockTransaction({
    skipUpdate: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_STAMP_REVERSAL_VERIFICATION_FAILED/,
  );

  assert.equal(db.audits.length, 0);
});

test("propagates audit failures to the surrounding transaction", async () => {
  const db = createMockTransaction({
    failAuditWrite: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /Simulated stamp reversal audit failure/,
  );

  assert.ok(db.calls.includes("UPDATE_STAMP"));
  assert.ok(db.calls.includes("CREATE_AUDIT"));
  assert.equal(db.audits.length, 0);
});

test("does not mutate the supplied reversal input", async () => {
  const db = createMockTransaction();

  const input = structuredClone(validInput);
  const before = structuredClone(input);

  await reverseLoyaltyStamp(db.tx, input);

  assert.deepEqual(input, before);
});
