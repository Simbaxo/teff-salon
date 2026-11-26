import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma } from "../src/generated/prisma/client";

import {
  loadLoyaltyStampCreditState,
  type LoyaltyStampCreditInput,
} from "../src/lib/loyalty/stamp-repository";

import type { LoyaltyStampRecord } from "../src/lib/loyalty/types";

const now = new Date("2026-11-25T15:00:00.000Z");

const visitDate = "2026-11-25";

const validInput: LoyaltyStampCreditInput = {
  memberId: 1,
  saleId: 100,
  visitDate,
};

function stamp(changes: Partial<LoyaltyStampRecord> = {}): LoyaltyStampRecord {
  return {
    id: 1,
    memberId: 1,
    saleId: 100,
    rewardId: null,
    status: "AVAILABLE",
    source: "CHECKOUT",
    visitDate,
    qualifyingAmount: 80000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,
    earnedAt: now,
    issuedAt: now,
    consumedAt: null,
    expiredAt: null,
    reversedAt: null,
    reason: null,
    idempotencyKey: "test-stamp:1",
    createdAt: now,
    updatedAt: now,
    ...changes,
  };
}

function createMockTransaction(records: LoyaltyStampRecord[] = []) {
  const calls: string[] = [];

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
        calls.push("FIND_SALE_STAMP");

        const identity = args.where.memberId_saleId;

        return (
          records.find(
            (record) =>
              record.memberId === identity.memberId &&
              record.saleId === identity.saleId,
          ) ?? null
        );
      },

      findMany: async (args: {
        where: {
          memberId: number;
          visitDate: string;
          status: {
            in: string[];
          };
        };
        orderBy: {
          id: "asc";
        };
        take: number;
      }) => {
        calls.push("FIND_DAILY_STAMP");

        assert.deepEqual(args.where.status.in, [
          "AVAILABLE",
          "CONSUMED",
          "EXPIRED",
        ]);

        assert.equal(args.take, 2);

        return records
          .filter(
            (record) =>
              record.memberId === args.where.memberId &&
              record.visitDate === args.where.visitDate &&
              args.where.status.in.includes(record.status),
          )
          .sort((first, second) => first.id - second.id)
          .slice(0, args.take);
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
  };
}

function load(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyStampCreditInput> = {},
) {
  return loadLoyaltyStampCreditState(tx, {
    ...validInput,
    ...changes,
  });
}

test("allows an uncredited sale and visit", async () => {
  const { tx } = createMockTransaction();

  const result = await load(tx);

  assert.deepEqual(result, {
    existingSaleStamp: null,
    existingDailyStamp: null,
    alreadyCreditedSale: false,
    alreadyEarnedStampForDay: false,
  });
});

test("recognizes an already credited sale", async () => {
  const record = stamp();

  const { tx } = createMockTransaction([record]);

  const result = await load(tx);

  assert.equal(result.alreadyCreditedSale, true);

  assert.deepEqual(result.existingSaleStamp, record);
});

test("recognizes an existing daily stamp", async () => {
  const { tx } = createMockTransaction([stamp({ saleId: 99 })]);

  const result = await load(tx);

  assert.equal(result.alreadyCreditedSale, false);

  assert.equal(result.alreadyEarnedStampForDay, true);
});

test("consumed stamps continue occupying the daily allowance", async () => {
  const { tx } = createMockTransaction([
    stamp({
      saleId: 99,
      status: "CONSUMED",
      rewardId: 200,
      consumedAt: now,
    }),
  ]);

  const result = await load(tx);

  assert.equal(result.alreadyEarnedStampForDay, true);
});

test("expired stamps continue occupying the daily allowance", async () => {
  const { tx } = createMockTransaction([
    stamp({
      saleId: 99,
      status: "EXPIRED",
      expiredAt: now,
    }),
  ]);

  const result = await load(tx);

  assert.equal(result.alreadyEarnedStampForDay, true);
});

test("reversed stamps do not occupy the daily allowance", async () => {
  const { tx } = createMockTransaction([
    stamp({
      saleId: 99,
      status: "REVERSED",
      reversedAt: now,
    }),
  ]);

  const result = await load(tx);

  assert.equal(result.alreadyEarnedStampForDay, false);

  assert.equal(result.alreadyCreditedSale, false);
});

test("reversed stamps still reserve the original sale ID", async () => {
  const { tx } = createMockTransaction([
    stamp({
      status: "REVERSED",
      reversedAt: now,
    }),
  ]);

  const result = await load(tx);

  assert.equal(result.alreadyCreditedSale, true);

  assert.equal(result.alreadyEarnedStampForDay, false);
});

test("ignores stamps belonging to other members", async () => {
  const { tx } = createMockTransaction([stamp({ memberId: 2 })]);

  const result = await load(tx);

  assert.equal(result.alreadyCreditedSale, false);

  assert.equal(result.alreadyEarnedStampForDay, false);
});

test("allows another qualifying calendar day", async () => {
  const { tx } = createMockTransaction([
    stamp({
      saleId: 99,
      visitDate: "2026-11-24",
    }),
  ]);

  const result = await load(tx);

  assert.equal(result.alreadyEarnedStampForDay, false);
});

test("prevents duplicate sale credit across different dates", async () => {
  const { tx } = createMockTransaction([
    stamp({
      visitDate: "2026-11-24",
    }),
  ]);

  const result = await load(tx);

  assert.equal(result.alreadyCreditedSale, true);

  assert.equal(result.alreadyEarnedStampForDay, false);
});

test("recognizes previously imported historical stamps", async () => {
  const { tx } = createMockTransaction([
    stamp({
      source: "HISTORICAL_IMPORT",
    }),
  ]);

  const result = await load(tx);

  assert.equal(result.alreadyCreditedSale, true);
});

test("recognizes manual stamps occupying the daily allowance", async () => {
  const { tx } = createMockTransaction([
    stamp({
      saleId: null,
      source: "MANUAL_ADJUSTMENT",
    }),
  ]);

  const result = await load(tx);

  assert.equal(result.alreadyEarnedStampForDay, true);

  assert.equal(result.alreadyCreditedSale, false);
});

test("rejects inconsistent duplicate daily stamps", async () => {
  const { tx } = createMockTransaction([
    stamp({
      id: 1,
      saleId: 99,
    }),
    stamp({
      id: 2,
      saleId: 100,
    }),
  ]);

  await assert.rejects(() => load(tx), /LOYALTY_DUPLICATE_DAILY_STAMPS/);
});

test("rejects invalid membership IDs before querying", async () => {
  const { tx, calls } = createMockTransaction();

  for (const memberId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(
      () => load(tx, { memberId }),
      /LOYALTY_INVALID_MEMBER_ID/,
    );
  }

  assert.deepEqual(calls, []);
});

test("rejects invalid sale IDs before querying", async () => {
  const { tx, calls } = createMockTransaction();

  for (const saleId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(() => load(tx, { saleId }), /LOYALTY_INVALID_SALE_ID/);
  }

  assert.deepEqual(calls, []);
});

test("rejects invalid visit dates before querying", async () => {
  const { tx, calls } = createMockTransaction();

  for (const invalidDate of ["2026-11-31", "2026-13-01", "25/11/2026", ""]) {
    await assert.rejects(
      () =>
        load(tx, {
          visitDate: invalidDate,
        }),
      /LOYALTY_INVALID_VISIT_DATE/,
    );
  }

  assert.deepEqual(calls, []);
});

test("checks the original sale before the daily allowance", async () => {
  const { tx, calls } = createMockTransaction();

  await load(tx);

  assert.deepEqual(calls, ["FIND_SALE_STAMP", "FIND_DAILY_STAMP"]);
});

test("propagates database read failures", async () => {
  const tx = {
    loyaltyStamp: {
      findUnique: async () => {
        throw new Error("Simulated database failure");
      },
    },
  } as unknown as Prisma.TransactionClient;

  await assert.rejects(() => load(tx), /Simulated database failure/);
});

test("does not mutate existing stamp records", async () => {
  const records = [stamp()];

  const original = JSON.stringify(records);

  const { tx } = createMockTransaction(records);

  await load(tx);

  assert.equal(JSON.stringify(records), original);
});
