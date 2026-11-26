import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyQualifyingVisit,
  LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  getLoyaltyQualifyingVisitKey,
  isSameLoyaltyQualifyingVisit,
  loadLoyaltyQualifyingVisit,
  recordLoyaltyQualifyingVisit,
  type LoyaltyQualifyingVisitInput,
} from "../src/lib/loyalty/qualifying-visit-repository";

const visitedAt = new Date("2026-11-25T15:00:00.000Z");

const qualifiedAt = new Date("2026-11-25T15:05:00.000Z");

const input: LoyaltyQualifyingVisitInput = {
  memberId: 1,
  saleId: 100,
  source: "CHECKOUT",
  qualifyingAmount: 80000,
  minimumQualifyingPurchase: 60000,
  programVersion: 1,
  visitedAt,
  qualifiedAt,
  stampAwarded: true,
  actorUserId: 1,
};

const existing: LoyaltyQualifyingVisit = {
  id: 500,
  memberId: 1,
  saleId: 100,
  status: "QUALIFIED",
  source: "CHECKOUT",
  visitDate: "2026-11-25",
  qualifyingAmount: 80000,
  minimumQualifyingPurchase: 60000,
  programVersion: 1,
  visitedAt,
  qualifiedAt,
  stampAwarded: true,
  reversedAt: null,
  reversalReason: null,
  idempotencyKey: "loyalty-visit:1:100",
  createdAt: qualifiedAt,
  updatedAt: qualifiedAt,
};

type MockOptions = {
  failVisitRead?: boolean;
  failVisitWrite?: boolean;
  failAuditWrite?: boolean;
};

function createMockTransaction(
  records: LoyaltyQualifyingVisit[] = [],
  options: MockOptions = {},
) {
  const calls: string[] = [];

  const visits = records.map((record) => ({ ...record }));

  const audits: Record<string, unknown>[] = [];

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

        if (options.failVisitRead) {
          throw new Error("Simulated visit read failure");
        }

        const identity = args.where.memberId_saleId;

        return (
          visits.find(
            (record) =>
              record.memberId === identity.memberId &&
              record.saleId === identity.saleId,
          ) ?? null
        );
      },

      create: async (args: { data: Partial<LoyaltyQualifyingVisit> }) => {
        calls.push("CREATE_VISIT");

        if (options.failVisitWrite) {
          throw new Error("Simulated visit write failure");
        }

        const record: LoyaltyQualifyingVisit = {
          ...existing,
          ...args.data,
          id: 500 + visits.length,
        };

        visits.push(record);

        return record;
      },
    },

    loyaltyAuditLog: {
      findUnique: async () => {
        calls.push("FIND_AUDIT");

        return null;
      },

      create: async (args: { data: Record<string, unknown> }) => {
        calls.push("CREATE_AUDIT");

        if (options.failAuditWrite) {
          throw new Error("Simulated audit write failure");
        }

        audits.push(args.data);

        return {
          ...args.data,
          id: audits.length,
          createdAt: qualifiedAt,
        } as unknown as LoyaltyAuditLog;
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

function record(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyQualifyingVisitInput> = {},
) {
  return recordLoyaltyQualifyingVisit(tx, {
    ...input,
    ...changes,
  });
}

test("generates a deterministic qualifying visit key", () => {
  assert.equal(getLoyaltyQualifyingVisitKey(1, 100), "loyalty-visit:1:100");
});

test("rejects invalid member identifiers", () => {
  for (const memberId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => getLoyaltyQualifyingVisitKey(memberId, 100),
      /LOYALTY_INVALID_QUALIFYING_VISIT_IDENTITY/,
    );
  }
});

test("rejects invalid sale identifiers", () => {
  for (const saleId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => getLoyaltyQualifyingVisitKey(1, saleId),
      /LOYALTY_INVALID_QUALIFYING_VISIT_IDENTITY/,
    );
  }
});

test("returns null when no qualifying visit exists", async () => {
  const { tx } = createMockTransaction();

  const result = await loadLoyaltyQualifyingVisit(tx, 1, 100);

  assert.equal(result, null);
});

test("loads existing qualifying activity", async () => {
  const { tx } = createMockTransaction([existing]);

  const result = await loadLoyaltyQualifyingVisit(tx, 1, 100);

  assert.deepEqual(result, existing);
});

test("loads previously reversed qualifying activity", async () => {
  const reversed: LoyaltyQualifyingVisit = {
    ...existing,
    status: "REVERSED",
    reversedAt: qualifiedAt,
    reversalReason: "FULL_REFUND",
  };

  const { tx } = createMockTransaction([reversed]);

  const result = await loadLoyaltyQualifyingVisit(tx, 1, 100);

  assert.equal(result?.status, "REVERSED");
});

test("rejects inconsistent stored idempotency keys", async () => {
  const { tx } = createMockTransaction([
    {
      ...existing,
      idempotencyKey: "incorrect-key",
    },
  ]);

  await assert.rejects(
    () => loadLoyaltyQualifyingVisit(tx, 1, 100),
    /LOYALTY_INCONSISTENT_QUALIFYING_VISIT/,
  );
});

test("creates a qualifying visit and audit event", async () => {
  const { tx, calls, visits, audits } = createMockTransaction();

  const result = await record(tx);

  assert.equal(result.duplicate, false);
  assert.equal(result.record.status, "QUALIFIED");
  assert.equal(visits.length, 1);
  assert.equal(audits.length, 1);

  assert.deepEqual(calls, [
    "FIND_VISIT",
    "CREATE_VISIT",
    "FIND_AUDIT",
    "CREATE_AUDIT",
  ]);
});

test("records qualifying activity without awarding a stamp", async () => {
  const { tx, visits, audits } = createMockTransaction();

  const result = await record(tx, {
    stampAwarded: false,
  });

  assert.equal(result.record.stampAwarded, false);

  assert.equal(visits.length, 1);
  assert.equal(audits.length, 1);

  assert.deepEqual(audits[0].newState, {
    status: "QUALIFIED",
    qualifyingAmount: 80000,
    minimumQualifyingPurchase: 60000,
    visitDate: "2026-11-25",
    visitedAt: visitedAt.toISOString(),
    stampAwarded: false,
  });
});

test("allows multiple qualifying sales on the same day", async () => {
  const { tx, visits, audits } = createMockTransaction();

  await record(tx);

  await record(tx, {
    saleId: 101,
    stampAwarded: false,
    visitedAt: new Date("2026-11-25T18:00:00.000Z"),
    qualifiedAt: new Date("2026-11-25T18:05:00.000Z"),
  });

  assert.equal(visits.length, 2);
  assert.equal(audits.length, 2);

  assert.equal(visits.filter((visit) => visit.stampAwarded).length, 1);
});

test("preserves the original financial qualification snapshot", async () => {
  const { tx } = createMockTransaction();

  const result = await record(tx, {
    qualifyingAmount: 90000,
    minimumQualifyingPurchase: 70000,
    programVersion: 2,
  });

  assert.equal(result.record.qualifyingAmount, 90000);

  assert.equal(result.record.minimumQualifyingPurchase, 70000);

  assert.equal(result.record.programVersion, 2);
});

test("accepts the exact qualifying purchase minimum", async () => {
  const { tx } = createMockTransaction();

  const result = await record(tx, {
    qualifyingAmount: 60000,
  });

  assert.equal(result.record.qualifyingAmount, 60000);
});

test("supports historical qualifying visits", async () => {
  const { tx } = createMockTransaction();

  const result = await record(tx, {
    source: "HISTORICAL_IMPORT",
    visitedAt: new Date("2026-11-01T15:00:00.000Z"),
  });

  assert.equal(result.record.source, "HISTORICAL_IMPORT");

  assert.equal(result.record.visitDate, "2026-11-01");
});

test("uses the Colombia-local calendar date", async () => {
  const { tx } = createMockTransaction();

  const result = await record(tx, {
    visitedAt: new Date("2026-11-26T04:59:59.999Z"),
    qualifiedAt: new Date("2026-11-26T05:05:00.000Z"),
  });

  assert.equal(result.record.visitDate, "2026-11-25");
});

test("recognizes identical qualifying visit records", () => {
  assert.equal(isSameLoyaltyQualifyingVisit(existing, input), true);
});

test("ignores a later processing timestamp during retries", () => {
  assert.equal(
    isSameLoyaltyQualifyingVisit(existing, {
      ...input,
      qualifiedAt: new Date("2026-11-26T15:00:00.000Z"),
    }),
    true,
  );
});

test("returns the existing record on an identical retry", async () => {
  const { tx, calls, visits, audits } = createMockTransaction([existing]);

  const result = await record(tx);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.id, existing.id);
  assert.equal(visits.length, 1);
  assert.equal(audits.length, 0);

  assert.deepEqual(calls, ["FIND_VISIT"]);
});

test("repeated processing creates only one visit and audit", async () => {
  const { tx, visits, audits } = createMockTransaction();

  const first = await record(tx);
  const second = await record(tx);

  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);

  assert.equal(visits.length, 1);
  assert.equal(audits.length, 1);
});

test("rejects conflicting qualifying amounts", async () => {
  const { tx, calls } = createMockTransaction([existing]);

  await assert.rejects(
    () =>
      record(tx, {
        qualifyingAmount: 95000,
      }),
    /LOYALTY_QUALIFYING_VISIT_IDEMPOTENCY_CONFLICT/,
  );

  assert.deepEqual(calls, ["FIND_VISIT"]);
});

test("rejects conflicting original minimum purchases", async () => {
  const { tx } = createMockTransaction([existing]);

  await assert.rejects(
    () =>
      record(tx, {
        minimumQualifyingPurchase: 50000,
      }),
    /LOYALTY_QUALIFYING_VISIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting program versions", async () => {
  const { tx } = createMockTransaction([existing]);

  await assert.rejects(
    () =>
      record(tx, {
        programVersion: 2,
      }),
    /LOYALTY_QUALIFYING_VISIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting visit timestamps", async () => {
  const { tx } = createMockTransaction([existing]);

  await assert.rejects(
    () =>
      record(tx, {
        visitedAt: new Date("2026-11-25T15:01:00.000Z"),
      }),
    /LOYALTY_QUALIFYING_VISIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting stamp-awarded flags", async () => {
  const { tx } = createMockTransaction([existing]);

  await assert.rejects(
    () =>
      record(tx, {
        stampAwarded: false,
      }),
    /LOYALTY_QUALIFYING_VISIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting qualification sources", async () => {
  const { tx } = createMockTransaction([existing]);

  await assert.rejects(
    () =>
      record(tx, {
        source: "HISTORICAL_IMPORT",
      }),
    /LOYALTY_QUALIFYING_VISIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("does not automatically restore reversed visits", async () => {
  const reversed: LoyaltyQualifyingVisit = {
    ...existing,
    status: "REVERSED",
    reversedAt: qualifiedAt,
    reversalReason: "FULL_REFUND",
  };

  const { tx, visits, audits, calls } = createMockTransaction([reversed]);

  const result = await record(tx);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.status, "REVERSED");

  assert.equal(visits.length, 1);
  assert.equal(audits.length, 0);

  assert.deepEqual(calls, ["FIND_VISIT"]);
});

test("rejects purchases below the qualifying minimum", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      record(tx, {
        qualifyingAmount: 59999,
      }),
    /LOYALTY_INVALID_QUALIFYING_VISIT_AMOUNT/,
  );

  assert.deepEqual(calls, []);
});

test("rejects invalid qualifying amounts", async () => {
  const { tx, calls } = createMockTransaction();

  for (const qualifyingAmount of [-1, 60000.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(
      () =>
        record(tx, {
          qualifyingAmount,
        }),
      /LOYALTY_INVALID_QUALIFYING_VISIT_AMOUNT/,
    );
  }

  assert.deepEqual(calls, []);
});

test("rejects invalid minimum purchase amounts", async () => {
  const { tx, calls } = createMockTransaction();

  for (const minimumQualifyingPurchase of [0, -1, 60000.5, NaN, Infinity]) {
    await assert.rejects(
      () =>
        record(tx, {
          minimumQualifyingPurchase,
        }),
      /LOYALTY_INVALID_QUALIFYING_VISIT_AMOUNT/,
    );
  }

  assert.deepEqual(calls, []);
});

test("rejects invalid program versions", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      record(tx, {
        programVersion: 0,
      }),
    /LOYALTY_INVALID_PROGRAM_VERSION/,
  );

  assert.deepEqual(calls, []);
});

test("rejects unsupported qualification sources", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      record(tx, {
        source: "INVALID" as LoyaltyQualifyingVisitInput["source"],
      }),
    /LOYALTY_INVALID_QUALIFYING_VISIT_SOURCE/,
  );

  assert.deepEqual(calls, []);
});

test("rejects invalid visit timestamps", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      record(tx, {
        visitedAt: new Date("invalid"),
      }),
    /LOYALTY_INVALID_QUALIFYING_VISIT_TIMESTAMP/,
  );

  assert.deepEqual(calls, []);
});

test("rejects qualification before the visit occurred", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      record(tx, {
        qualifiedAt: new Date(visitedAt.getTime() - 1),
      }),
    /LOYALTY_INVALID_QUALIFYING_VISIT_TIMESTAMP/,
  );

  assert.deepEqual(calls, []);
});

test("rejects invalid stamp-awarded flags", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      record(tx, {
        stampAwarded: "true" as unknown as boolean,
      }),
    /LOYALTY_INVALID_STAMP_AWARDED_FLAG/,
  );

  assert.deepEqual(calls, []);
});

test("rejects invalid audit actor identifiers", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      record(tx, {
        actorUserId: 0,
      }),
    /LOYALTY_INVALID_ACTOR_ID/,
  );

  assert.deepEqual(calls, []);
});

test("records the correct qualifying visit audit action", async () => {
  const { tx, audits } = createMockTransaction();

  const result = await record(tx);

  assert.equal(audits[0].action, "VISIT_QUALIFIED");

  assert.equal(audits[0].entityType, "LoyaltyQualifyingVisit");

  assert.equal(audits[0].entityId, result.record.id);

  assert.equal(audits[0].idempotencyKey, "loyalty-audit:visit-qualified:1:100");
});

test("supports automatic activity without a staff actor", async () => {
  const { tx, audits } = createMockTransaction();

  await record(tx, {
    actorUserId: null,
  });

  assert.equal(audits[0].actorUserId, null);
});

test("propagates qualifying visit read failures", async () => {
  const { tx } = createMockTransaction([], { failVisitRead: true });

  await assert.rejects(() => record(tx), /Simulated visit read failure/);
});

test("propagates qualifying visit write failures", async () => {
  const { tx, audits } = createMockTransaction([], { failVisitWrite: true });

  await assert.rejects(() => record(tx), /Simulated visit write failure/);

  assert.equal(audits.length, 0);
});

test("propagates audit failures to the surrounding transaction", async () => {
  const { tx } = createMockTransaction([], { failAuditWrite: true });

  await assert.rejects(() => record(tx), /Simulated audit write failure/);
});

test("does not mutate the supplied qualifying visit input", async () => {
  const original = JSON.stringify(input);

  const { tx } = createMockTransaction();

  await record(tx);

  assert.equal(JSON.stringify(input), original);
});
