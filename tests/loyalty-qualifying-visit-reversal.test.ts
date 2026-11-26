import assert from "node:assert/strict";
import { test } from "node:test";

import {
  Prisma,
  type LoyaltyQualifyingVisit,
  type LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  reverseLoyaltyQualifyingVisit,
  getLoyaltyVisitReversalAuditKey,
  type LoyaltyQualifyingVisitReversalInput,
} from "../src/lib/loyalty/qualifying-visit-reversal";

const visitedAt = new Date("2026-11-20T15:00:00.000Z");
const now = new Date("2026-11-25T15:00:00.000Z");

function createVisit(
  changes: Partial<LoyaltyQualifyingVisit> = {},
): LoyaltyQualifyingVisit {
  return {
    id: 1,
    memberId: 1,
    saleId: 500,

    status: "QUALIFIED",
    source: "CHECKOUT",

    visitDate: "2026-11-20",

    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,

    visitedAt,
    qualifiedAt: visitedAt,

    stampAwarded: true,

    reversedAt: null,
    reversalReason: null,

    idempotencyKey: "loyalty-visit:1:500",

    createdAt: visitedAt,
    updatedAt: visitedAt,

    ...changes,
  };
}

type MockOptions = {
  visits?: LoyaltyQualifyingVisit[];
  audits?: LoyaltyAuditLog[];

  failRead?: boolean;
  failUpdate?: boolean;
  failAuditWrite?: boolean;

  updateConflict?: boolean;
  skipUpdate?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const visits = structuredClone(options.visits ?? [createVisit()]);

  const audits = structuredClone(options.audits ?? []);

  const tx = {
    loyaltyQualifyingVisit: {
      findUnique: async (args: {
        where: {
          memberId_saleId: {
            memberId: number;
            saleId: number;
          };
        };
      }) => {
        calls.push("FIND_VISIT");

        if (options.failRead) {
          throw new Error("Simulated qualifying visit read failure");
        }

        const identity = args.where.memberId_saleId;

        return structuredClone(
          visits.find(
            (visit) =>
              visit.memberId === identity.memberId &&
              visit.saleId === identity.saleId,
          ) ?? null,
        );
      },

      updateMany: async (args: {
        where: {
          id: number;
          memberId: number;
          saleId: number;
          status: string;
          reversedAt: null;
          reversalReason: null;
        };

        data: Partial<LoyaltyQualifyingVisit>;
      }) => {
        calls.push("UPDATE_VISIT");

        if (options.failUpdate) {
          throw new Error("Simulated qualifying visit update failure");
        }

        if (options.updateConflict) {
          return { count: 0 };
        }

        const where = args.where;

        const records = visits.filter(
          (visit) =>
            visit.id === where.id &&
            visit.memberId === where.memberId &&
            visit.saleId === where.saleId &&
            visit.status === where.status &&
            visit.reversedAt === where.reversedAt &&
            visit.reversalReason === where.reversalReason,
        );

        if (!options.skipUpdate) {
          for (const visit of records) {
            Object.assign(visit, args.data, {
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
          throw new Error("Simulated reversal audit write failure");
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
    visits,
    audits,
  };
}

const validInput: LoyaltyQualifyingVisitReversalInput = {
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
  changes: Partial<LoyaltyQualifyingVisitReversalInput> = {},
) {
  return reverseLoyaltyQualifyingVisit(tx, {
    ...validInput,
    ...changes,
  });
}

// Qualification preservation.

test("handles sales without qualifying visits", async () => {
  const db = createMockTransaction({
    visits: [],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "NOT_FOUND");
  assert.equal(result.visit, null);
  assert.equal(result.activityRecalculationRequired, false);

  assert.equal(db.audits.length, 0);
  assert.ok(!db.calls.includes("UPDATE_VISIT"));
});

test("preserves visits above the original minimum", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 80000,
  });

  assert.equal(result.status, "PRESERVED");
  assert.equal(result.visit?.status, "QUALIFIED");
  assert.equal(result.activityRecalculationRequired, false);

  assert.equal(db.audits.length, 0);
});

test("preserves visits at the exact original minimum", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 60000,
  });

  assert.equal(result.status, "PRESERVED");
  assert.equal(db.visits[0].status, "QUALIFIED");

  assert.ok(!db.calls.includes("UPDATE_VISIT"));
});

test("uses the original qualifying purchase minimum", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        minimumQualifyingPurchase: 50000,
      }),
    ],
  });

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 55000,
    programVersion: 2,
  });

  assert.equal(result.status, "PRESERVED");
  assert.equal(result.visit?.minimumQualifyingPurchase, 50000);
});

// Successful reversals.

test("reverses visits below the original minimum", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx);

  assert.equal(result.status, "REVERSED");
  assert.equal(result.visit?.status, "REVERSED");
  assert.equal(db.visits[0].status, "REVERSED");

  assert.equal(result.activityRecalculationRequired, true);
});

test("reverses qualifying visits after a full refund", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 0,
    fullyRefunded: true,
    reason: "Full refund",
  });

  assert.equal(result.status, "REVERSED");
  assert.equal(result.visit?.reversalReason, "Full refund");
});

test("reverses qualifying visits without awarded stamps", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        stampAwarded: false,
      }),
    ],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "REVERSED");
  assert.equal(result.visit?.stampAwarded, false);

  assert.equal(result.activityRecalculationRequired, true);
});

test("supports reversing historical qualifying activity", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        source: "HISTORICAL_IMPORT",
      }),
    ],
  });

  const result = await reverse(db.tx);

  assert.equal(result.status, "REVERSED");
  assert.equal(result.visit?.source, "HISTORICAL_IMPORT");
});

test("preserves the original financial qualification snapshot", async () => {
  const original = createVisit();

  const db = createMockTransaction({
    visits: [original],
  });

  const result = await reverse(db.tx);

  assert.deepEqual(result.visit, {
    ...original,
    status: "REVERSED",
    reversedAt: now,
    reversalReason: "Partial refund",
    updatedAt: now,
  });
});

test("preserves the correction timestamp", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx);

  assert.deepEqual(result.visit?.reversedAt, now);
});

test("normalizes surrounding whitespace in reversal reasons", async () => {
  const db = createMockTransaction();

  const result = await reverse(db.tx, {
    reason: "  Partial refund  ",
  });

  assert.equal(result.visit?.reversalReason, "Partial refund");

  assert.equal(db.audits[0].reason, "Partial refund");
});

test("does not reverse another member's qualifying visit", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit(),

      createVisit({
        id: 2,
        memberId: 2,
        idempotencyKey: "loyalty-visit:2:500",
      }),
    ],
  });

  await reverse(db.tx);

  assert.equal(db.visits[0].status, "REVERSED");
  assert.equal(db.visits[1].status, "QUALIFIED");
});

// Immutable audit history.

test("generates a deterministic visit reversal audit key", () => {
  assert.equal(
    getLoyaltyVisitReversalAuditKey(1),
    "loyalty-audit:visit-reversed:1",
  );
});

test("rejects invalid visit reversal audit identifiers", () => {
  for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => getLoyaltyVisitReversalAuditKey(id),
      /LOYALTY_INVALID_QUALIFYING_VISIT_ID/,
    );
  }
});

test("creates an immutable visit reversal audit", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  assert.equal(db.audits.length, 1);

  const audit = db.audits[0];

  assert.equal(audit.action, "VISIT_REVERSED");
  assert.equal(audit.entityType, "LoyaltyQualifyingVisit");
  assert.equal(audit.entityId, 1);
  assert.equal(audit.memberId, 1);
  assert.equal(audit.actorUserId, 7);
});

test("records original and corrected financial values", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  assert.deepEqual(db.audits[0].previousState, {
    status: "QUALIFIED",
    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,
    stampAwarded: true,
    reversedAt: null,
  });

  assert.deepEqual(db.audits[0].newState, {
    status: "REVERSED",
    correctedEligibleAmount: 50000,
    fullyRefunded: false,
    reversedAt: now.toISOString(),
  });
});

test("preserves original and current program versions", async () => {
  const db = createMockTransaction();

  await reverse(db.tx, {
    programVersion: 2,
  });

  const audit = db.audits[0];

  assert.equal(audit.programVersion, 2);

  assert.deepEqual(audit.metadata, {
    saleId: 500,
    visitDate: "2026-11-20",
    originalProgramVersion: 1,
  });

  assert.equal(db.visits[0].programVersion, 1);
});

test("updates the visit before recording its reversal audit", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  const updateIndex = db.calls.indexOf("UPDATE_VISIT");

  const auditIndex = db.calls.indexOf("CREATE_AUDIT");

  assert.ok(updateIndex >= 0);
  assert.ok(auditIndex > updateIndex);
});

// Duplicate protection.

test("repeated reversals preserve the original record", async () => {
  const db = createMockTransaction();

  const first = await reverse(db.tx);
  const second = await reverse(db.tx);

  assert.equal(first.status, "REVERSED");
  assert.equal(second.status, "ALREADY_REVERSED");

  assert.deepEqual(first.visit, second.visit);
  assert.equal(db.audits.length, 1);

  assert.equal(second.activityRecalculationRequired, false);
});

test("repeated reversals do not overwrite the original reason", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  const result = await reverse(db.tx, {
    reason: "Different correction reason",
    now: new Date("2026-11-26T15:00:00.000Z"),
  });

  assert.equal(result.status, "ALREADY_REVERSED");

  assert.equal(result.visit?.reversalReason, "Partial refund");

  assert.deepEqual(result.visit?.reversedAt, now);
  assert.equal(db.audits.length, 1);
});

test("does not automatically restore reversed qualifying activity", async () => {
  const db = createMockTransaction();

  await reverse(db.tx);

  const result = await reverse(db.tx, {
    correctedEligibleAmount: 100000,
  });

  assert.equal(result.status, "ALREADY_REVERSED");
  assert.equal(result.visit?.status, "REVERSED");
});

test("rejects an unexpected duplicate reversal audit", async () => {
  const original = createMockTransaction();

  await reverse(original.tx);

  const db = createMockTransaction({
    audits: original.audits,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_VISIT_REVERSAL_AUDIT_CONFLICT/,
  );

  assert.equal(db.audits.length, 1);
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
      /LOYALTY_INVALID_VISIT_REVERSAL_IDENTITY/,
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
      /LOYALTY_INVALID_VISIT_REVERSAL_AMOUNT/,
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
    /LOYALTY_INVALID_VISIT_REVERSAL_AMOUNT/,
  );
});

test("rejects empty or excessively long reversal reasons", async () => {
  const db = createMockTransaction();

  for (const reason of ["", "   ", "x".repeat(501)]) {
    await assert.rejects(
      () => reverse(db.tx, { reason }),
      /LOYALTY_INVALID_VISIT_REVERSAL_REASON/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid correction timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      reverse(db.tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_VISIT_REVERSAL_TIMESTAMP/,
  );
});

test("rejects reversals before the original qualification", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      reverse(db.tx, {
        now: new Date(visitedAt.getTime() - 1),
      }),
    /LOYALTY_INVALID_VISIT_REVERSAL_TIMESTAMP/,
  );
});

// Stored record integrity.

test("rejects invalid original qualification snapshots", async () => {
  for (const changes of [
    { minimumQualifyingPurchase: 0 },
    { qualifyingAmount: 50000 },
    { programVersion: 0 },
  ]) {
    const db = createMockTransaction({
      visits: [createVisit(changes)],
    });

    await assert.rejects(
      () => reverse(db.tx),
      /LOYALTY_INVALID_ORIGINAL_VISIT_QUALIFICATION/,
    );

    assert.ok(!db.calls.includes("UPDATE_VISIT"));
  }
});

test("rejects inconsistent active visit reversal fields", async () => {
  for (const changes of [
    { reversedAt: now },
    { reversalReason: "Unexpected reversal" },
  ]) {
    const db = createMockTransaction({
      visits: [createVisit(changes)],
    });

    await assert.rejects(
      () => reverse(db.tx),
      /LOYALTY_INCONSISTENT_QUALIFYING_VISIT/,
    );
  }
});

test("rejects inconsistent previously reversed visits", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        status: "REVERSED",
        reversedAt: null,
        reversalReason: "Full refund",
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_REVERSED_VISIT/,
  );
});

test("rejects reversal timestamps preceding qualification", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        status: "REVERSED",
        reversedAt: new Date(visitedAt.getTime() - 1),
        reversalReason: "Full refund",
      }),
    ],
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_INCONSISTENT_REVERSED_VISIT/,
  );
});

// Database failure propagation.

test("propagates qualifying visit read failures", async () => {
  const db = createMockTransaction({
    failRead: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /Simulated qualifying visit read failure/,
  );
});

test("propagates qualifying visit update failures", async () => {
  const db = createMockTransaction({
    failUpdate: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /Simulated qualifying visit update failure/,
  );

  assert.equal(db.audits.length, 0);
});

test("rejects conditional update conflicts", async () => {
  const db = createMockTransaction({
    updateConflict: true,
  });

  await assert.rejects(() => reverse(db.tx), /LOYALTY_VISIT_REVERSAL_CONFLICT/);

  assert.equal(db.visits[0].status, "QUALIFIED");
  assert.equal(db.audits.length, 0);
});

test("verifies the final persisted reversal state", async () => {
  const db = createMockTransaction({
    skipUpdate: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /LOYALTY_VISIT_REVERSAL_VERIFICATION_FAILED/,
  );

  assert.equal(db.audits.length, 0);
});

test("propagates audit failures to the surrounding transaction", async () => {
  const db = createMockTransaction({
    failAuditWrite: true,
  });

  await assert.rejects(
    () => reverse(db.tx),
    /Simulated reversal audit write failure/,
  );

  assert.ok(db.calls.includes("UPDATE_VISIT"));
  assert.ok(db.calls.includes("CREATE_AUDIT"));
  assert.equal(db.audits.length, 0);
});

test("does not mutate the supplied reversal input", async () => {
  const db = createMockTransaction();

  const input = structuredClone(validInput);
  const before = structuredClone(input);

  await reverseLoyaltyQualifyingVisit(db.tx, input);

  assert.deepEqual(input, before);
});
