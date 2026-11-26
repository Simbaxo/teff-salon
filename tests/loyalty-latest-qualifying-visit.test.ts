import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyQualifyingVisit,
} from "../src/generated/prisma/client";

import { loadLatestLoyaltyQualifyingVisit } from "../src/lib/loyalty/qualifying-visit-repository";

import { getLoyaltyLocalDate } from "../src/lib/loyalty/dates";

const now = new Date("2026-11-25T18:00:00.000Z");

function createVisit(
  changes: Partial<LoyaltyQualifyingVisit> = {},
): LoyaltyQualifyingVisit {
  const visitedAt = new Date("2026-11-20T15:00:00.000Z");

  const record: LoyaltyQualifyingVisit = {
    id: 1,
    memberId: 1,
    saleId: 100,

    status: "QUALIFIED",
    source: "CHECKOUT",

    visitDate: getLoyaltyLocalDate(visitedAt),

    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,

    programVersion: 1,

    visitedAt,
    qualifiedAt: visitedAt,

    stampAwarded: true,

    reversedAt: null,
    reversalReason: null,

    idempotencyKey: "loyalty-visit:1:100",

    createdAt: visitedAt,
    updatedAt: visitedAt,

    ...changes,
  };

  if (changes.visitDate === undefined) {
    record.visitDate = getLoyaltyLocalDate(record.visitedAt);
  }

  if (changes.idempotencyKey === undefined) {
    record.idempotencyKey = `loyalty-visit:${record.memberId}:${record.saleId}`;
  }

  return record;
}

function createMockTransaction(
  visits: LoyaltyQualifyingVisit[] = [],
  options: {
    forcedRecord?: LoyaltyQualifyingVisit;
    failRead?: boolean;
  } = {},
) {
  const records = structuredClone(visits);

  const calls: string[] = [];

  const tx = {
    loyaltyQualifyingVisit: {
      findFirst: async (args: {
        where: {
          memberId: number;
          status: string;
        };

        orderBy: unknown;
      }) => {
        calls.push("FIND_LATEST_VISIT");

        if (options.failRead) {
          throw new Error("Simulated qualifying activity read failure");
        }

        assert.equal(args.where.status, "QUALIFIED");

        assert.deepEqual(args.orderBy, [{ visitedAt: "desc" }, { id: "desc" }]);

        if (options.forcedRecord) {
          return structuredClone(options.forcedRecord);
        }

        const matching = records
          .filter(
            (visit) =>
              visit.memberId === args.where.memberId &&
              visit.status === args.where.status,
          )
          .sort(
            (a, b) =>
              b.visitedAt.getTime() - a.visitedAt.getTime() || b.id - a.id,
          );

        return structuredClone(matching[0] ?? null);
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    records,
  };
}

function loadLatest(
  tx: Prisma.TransactionClient,
  memberId = 1,
  processingTime = now,
) {
  return loadLatestLoyaltyQualifyingVisit(tx, memberId, processingTime);
}

// Latest qualifying activity selection.

test("returns null when no qualifying activity exists", async () => {
  const db = createMockTransaction();

  assert.equal(await loadLatest(db.tx), null);
});

test("returns the only qualifying visit", async () => {
  const visit = createVisit();

  const db = createMockTransaction([visit]);

  assert.deepEqual(await loadLatest(db.tx), visit);
});

test("returns the latest qualifying purchase regardless of input ordering", async () => {
  const older = createVisit({
    id: 1,
    saleId: 100,
  });

  const latest = createVisit({
    id: 2,
    saleId: 101,

    visitedAt: new Date("2026-11-24T15:00:00.000Z"),

    qualifiedAt: new Date("2026-11-24T15:05:00.000Z"),
  });

  const db = createMockTransaction([latest, older]);

  assert.deepEqual(await loadLatest(db.tx), latest);
});

test("uses actual visit chronology instead of qualification processing time", async () => {
  const older = createVisit({
    id: 1,
    saleId: 100,

    qualifiedAt: new Date("2026-11-25T17:00:00.000Z"),
  });

  const latest = createVisit({
    id: 2,
    saleId: 101,

    visitedAt: new Date("2026-11-24T15:00:00.000Z"),

    qualifiedAt: new Date("2026-11-24T15:05:00.000Z"),
  });

  const db = createMockTransaction([older, latest]);

  assert.deepEqual(await loadLatest(db.tx), latest);
});

test("uses the highest visit ID when timestamps are identical", async () => {
  const first = createVisit({
    id: 1,
    saleId: 100,
  });

  const second = createVisit({
    id: 2,
    saleId: 101,
  });

  const db = createMockTransaction([first, second]);

  assert.equal((await loadLatest(db.tx))?.id, 2);
});

// Reversed activity.

test("excludes the latest visit after it is reversed", async () => {
  const older = createVisit();

  const reversed = createVisit({
    id: 2,
    saleId: 101,

    visitedAt: new Date("2026-11-24T15:00:00.000Z"),

    qualifiedAt: new Date("2026-11-24T15:05:00.000Z"),

    status: "REVERSED",

    reversedAt: now,
    reversalReason: "Full refund",
  });

  const db = createMockTransaction([older, reversed]);

  assert.deepEqual(await loadLatest(db.tx), older);
});

test("returns null when all qualifying visits are reversed", async () => {
  const db = createMockTransaction([
    createVisit({
      status: "REVERSED",

      reversedAt: now,
      reversalReason: "Full refund",
    }),
  ]);

  assert.equal(await loadLatest(db.tx), null);
});

test("reversing an older purchase preserves the latest qualifying activity", async () => {
  const older = createVisit({
    status: "REVERSED",

    reversedAt: now,
    reversalReason: "Full refund",
  });

  const latest = createVisit({
    id: 2,
    saleId: 101,

    visitedAt: new Date("2026-11-24T15:00:00.000Z"),

    qualifiedAt: new Date("2026-11-24T15:05:00.000Z"),
  });

  const db = createMockTransaction([older, latest]);

  assert.deepEqual(await loadLatest(db.tx), latest);
});

// Same-day purchases.

test("includes qualifying purchases that did not award a stamp", async () => {
  const visit = createVisit({
    stampAwarded: false,
  });

  const db = createMockTransaction([visit]);

  assert.deepEqual(await loadLatest(db.tx), visit);
});

test("uses the latest same-day purchase even without another stamp", async () => {
  const first = createVisit();

  const second = createVisit({
    id: 2,
    saleId: 101,

    visitedAt: new Date("2026-11-20T21:00:00.000Z"),

    qualifiedAt: new Date("2026-11-20T21:05:00.000Z"),

    stampAwarded: false,
  });

  const db = createMockTransaction([first, second]);

  assert.equal((await loadLatest(db.tx))?.id, 2);
});

test("preserves same-day qualifying activity when the original stamped visit is reversed", async () => {
  const first = createVisit({
    status: "REVERSED",

    reversedAt: now,
    reversalReason: "Full refund",
  });

  const second = createVisit({
    id: 2,
    saleId: 101,

    visitedAt: new Date("2026-11-20T21:00:00.000Z"),

    qualifiedAt: new Date("2026-11-20T21:05:00.000Z"),

    stampAwarded: false,
  });

  const db = createMockTransaction([first, second]);

  assert.deepEqual(await loadLatest(db.tx), second);
});

// Historical activity and membership isolation.

test("includes historical qualifying visits", async () => {
  const visit = createVisit({
    source: "HISTORICAL_IMPORT",
  });

  const db = createMockTransaction([visit]);

  assert.deepEqual(await loadLatest(db.tx), visit);
});

test("excludes qualifying activity belonging to other members", async () => {
  const db = createMockTransaction([
    createVisit({
      memberId: 2,
    }),
  ]);

  assert.equal(await loadLatest(db.tx), null);
});

test("uses the requested membership identity", async () => {
  const visit = createVisit({
    memberId: 2,
  });

  const db = createMockTransaction([visit]);

  assert.deepEqual(await loadLatest(db.tx, 2), visit);
});

test("preserves qualification under the original program version", async () => {
  const visit = createVisit({
    qualifyingAmount: 50000,
    minimumQualifyingPurchase: 50000,
    programVersion: 2,
  });

  const db = createMockTransaction([visit]);

  assert.deepEqual(await loadLatest(db.tx), visit);
});

// Input validation.

test("rejects invalid member identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(
      () => loadLatest(db.tx, id),
      /LOYALTY_INVALID_ACTIVITY_MEMBER_ID/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid processing timestamps before querying", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => loadLatest(db.tx, 1, new Date("invalid")),
    /LOYALTY_INVALID_ACTIVITY_TIMESTAMP/,
  );

  assert.equal(db.calls.length, 0);
});

// Persisted record integrity.

test("rejects an invalid stored visit identifier", async () => {
  const db = createMockTransaction([], {
    forcedRecord: createVisit({
      id: 0,
    }),
  });

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_INCONSISTENT_QUALIFYING_ACTIVITY/,
  );
});

test("rejects a returned visit belonging to another member", async () => {
  const db = createMockTransaction([], {
    forcedRecord: createVisit({
      memberId: 2,
    }),
  });

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_INCONSISTENT_QUALIFYING_ACTIVITY/,
  );
});

test("rejects an unexpectedly returned reversed visit", async () => {
  const db = createMockTransaction([], {
    forcedRecord: createVisit({
      status: "REVERSED",

      reversedAt: now,
      reversalReason: "Full refund",
    }),
  });

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_INCONSISTENT_QUALIFYING_ACTIVITY/,
  );
});

test("rejects qualifying visits with reversal timestamps", async () => {
  const db = createMockTransaction([
    createVisit({
      reversedAt: now,
    }),
  ]);

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_INCONSISTENT_QUALIFYING_ACTIVITY/,
  );
});

test("rejects qualifying visits with reversal reasons", async () => {
  const db = createMockTransaction([
    createVisit({
      reversalReason: "Full refund",
    }),
  ]);

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_INCONSISTENT_QUALIFYING_ACTIVITY/,
  );
});

test("rejects visits below their original qualifying minimum", async () => {
  const db = createMockTransaction([
    createVisit({
      qualifyingAmount: 59999,
    }),
  ]);

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_INVALID_QUALIFYING_VISIT_AMOUNT/,
  );
});

test("accepts visits at their exact original qualifying minimum", async () => {
  const db = createMockTransaction([
    createVisit({
      qualifyingAmount: 60000,
    }),
  ]);

  assert.equal((await loadLatest(db.tx))?.qualifyingAmount, 60000);
});

test("rejects invalid original program versions", async () => {
  const db = createMockTransaction([
    createVisit({
      programVersion: 0,
    }),
  ]);

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_INVALID_PROGRAM_VERSION/,
  );
});

test("rejects qualification timestamps preceding the visit", async () => {
  const db = createMockTransaction([
    createVisit({
      qualifiedAt: new Date("2026-11-19T15:00:00.000Z"),
    }),
  ]);

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_INVALID_QUALIFYING_VISIT_TIMESTAMP/,
  );
});

test("rejects future qualifying visits", async () => {
  const future = new Date("2026-11-26T15:00:00.000Z");

  const db = createMockTransaction([
    createVisit({
      visitedAt: future,
      qualifiedAt: future,
    }),
  ]);

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_FUTURE_QUALIFYING_ACTIVITY/,
  );
});

test("rejects future qualification timestamps", async () => {
  const db = createMockTransaction([
    createVisit({
      qualifiedAt: new Date("2026-11-26T15:00:00.000Z"),
    }),
  ]);

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_FUTURE_QUALIFYING_ACTIVITY/,
  );
});

test("accepts qualifying activity at the current processing timestamp", async () => {
  const visit = createVisit({
    visitedAt: now,
    qualifiedAt: now,
  });

  const db = createMockTransaction([visit]);

  assert.deepEqual(await loadLatest(db.tx), visit);
});

test("rejects inconsistent Colombia-local visit dates", async () => {
  const db = createMockTransaction([
    createVisit({
      visitDate: "2026-11-19",
    }),
  ]);

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_INCONSISTENT_ACTIVITY_VISIT_DATE/,
  );
});

test("preserves Colombia-local dates across UTC midnight", async () => {
  const visitedAt = new Date("2026-11-21T02:00:00.000Z");

  const visit = createVisit({
    visitedAt,
    qualifiedAt: visitedAt,

    visitDate: "2026-11-20",
  });

  const db = createMockTransaction([visit]);

  assert.equal((await loadLatest(db.tx))?.visitDate, "2026-11-20");
});

test("rejects inconsistent qualifying visit keys", async () => {
  const db = createMockTransaction([
    createVisit({
      idempotencyKey: "loyalty-visit:2:999",
    }),
  ]);

  await assert.rejects(
    () => loadLatest(db.tx),
    /LOYALTY_INCONSISTENT_ACTIVITY_KEY/,
  );
});

// Read-only behavior and failure propagation.

test("propagates database read failures", async () => {
  const db = createMockTransaction([], {
    failRead: true,
  });

  await assert.rejects(
    () => loadLatest(db.tx),
    /Simulated qualifying activity read failure/,
  );
});

test("uses one database query per lookup", async () => {
  const db = createMockTransaction([createVisit()]);

  await loadLatest(db.tx);

  assert.deepEqual(db.calls, ["FIND_LATEST_VISIT"]);
});

test("repeated lookups return identical results", async () => {
  const db = createMockTransaction([createVisit()]);

  const first = await loadLatest(db.tx);
  const second = await loadLatest(db.tx);

  assert.deepEqual(first, second);
});

test("does not modify existing qualifying visit records", async () => {
  const db = createMockTransaction([createVisit()]);

  const before = structuredClone(db.records);

  await loadLatest(db.tx);

  assert.deepEqual(db.records, before);
});

test("does not modify the supplied processing timestamp", async () => {
  const db = createMockTransaction([createVisit()]);

  const processingTime = new Date(now);
  const originalTime = processingTime.getTime();

  await loadLatest(db.tx, 1, processingTime);

  assert.equal(processingTime.getTime(), originalTime);
});
