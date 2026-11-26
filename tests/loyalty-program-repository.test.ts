import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma } from "../src/generated/prisma/client";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  loadLoyaltyProgram,
  type LoyaltyProgramLockMode,
} from "../src/lib/loyalty/program-repository";

import type { LoyaltyProgramConfig } from "../src/lib/loyalty/types";

const now = new Date("2026-11-25T15:00:00.000Z");

const program: LoyaltyProgramConfig = {
  id: LOYALTY_PROGRAM_ID,
  ...LOYALTY_DEFAULTS,
  launchedAt: null,
  pausedAt: null,
  historicalImportedAt: null,
  createdAt: now,
  updatedAt: now,
};

function createMockTransaction(storedProgram: LoyaltyProgramConfig | null) {
  const calls: string[] = [];
  const requestedIds: number[] = [];

  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ..._values: unknown[]) => {
      const query = strings.join("?");

      if (query.includes("pg_advisory_xact_lock_shared")) {
        calls.push("SHARED_LOCK");
      } else if (query.includes("pg_advisory_xact_lock")) {
        calls.push("EXCLUSIVE_LOCK");
      } else {
        throw new Error("Unexpected database query.");
      }

      return [];
    },

    loyaltyProgram: {
      findUnique: async (args: {
        where: {
          id: number;
        };
      }) => {
        calls.push("FIND_PROGRAM");
        requestedIds.push(args.where.id);

        return storedProgram;
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    requestedIds,
  };
}

test("loads the singleton loyalty program", async () => {
  const { tx } = createMockTransaction(program);

  const result = await loadLoyaltyProgram(tx);

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.deepEqual(result.data, program);
});

test("loads program ID 1 exclusively", async () => {
  const { tx, requestedIds } = createMockTransaction(program);

  await loadLoyaltyProgram(tx);

  assert.deepEqual(requestedIds, [LOYALTY_PROGRAM_ID]);
});

test("acquires a shared lock by default", async () => {
  const { tx, calls } = createMockTransaction(program);

  await loadLoyaltyProgram(tx);

  assert.deepEqual(calls, ["SHARED_LOCK", "FIND_PROGRAM"]);
});

test("supports explicit shared program locking", async () => {
  const { tx, calls } = createMockTransaction(program);

  await loadLoyaltyProgram(tx, "SHARED");

  assert.deepEqual(calls, ["SHARED_LOCK", "FIND_PROGRAM"]);
});

test("supports exclusive program locking", async () => {
  const { tx, calls } = createMockTransaction(program);

  await loadLoyaltyProgram(tx, "EXCLUSIVE");

  assert.deepEqual(calls, ["EXCLUSIVE_LOCK", "FIND_PROGRAM"]);
});

test("rejects unsupported lock modes", async () => {
  const { tx, calls } = createMockTransaction(program);

  await assert.rejects(
    () => loadLoyaltyProgram(tx, "INVALID" as LoyaltyProgramLockMode),
    /LOYALTY_INVALID_PROGRAM_LOCK_MODE/,
  );

  assert.deepEqual(calls, []);
});

test("rejects a missing program configuration", async () => {
  const { tx } = createMockTransaction(null);

  const result = await loadLoyaltyProgram(tx);

  if (result.success) {
    throw new Error("Expected missing program rejection.");
  }

  assert.equal(result.reason, "PROGRAM_NOT_CONFIGURED");
});

test("rejects invalid stored configuration", async () => {
  const { tx } = createMockTransaction({
    ...program,
    stampsRequired: 0,
  });

  const result = await loadLoyaltyProgram(tx);

  if (result.success) {
    throw new Error("Expected invalid program rejection.");
  }

  assert.equal(result.reason, "PROGRAM_NOT_CONFIGURED");
});

test("rejects configuration without commission protection", async () => {
  const { tx } = createMockTransaction({
    ...program,
    protectTechnicianCommissions: false,
  });

  const result = await loadLoyaltyProgram(tx);

  assert.equal(result.success, false);
});

test("rejects configuration permitting discount stacking", async () => {
  const { tx } = createMockTransaction({
    ...program,
    allowDiscountStacking: true,
  });

  const result = await loadLoyaltyProgram(tx);

  assert.equal(result.success, false);
});

test("loads DRAFT configuration without activating it", async () => {
  const { tx } = createMockTransaction(program);

  const result = await loadLoyaltyProgram(tx);

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.status, "DRAFT");
  assert.equal(result.data.launchedAt, null);
});

test("loads ACTIVE configuration", async () => {
  const { tx } = createMockTransaction({
    ...program,
    status: "ACTIVE",
    launchedAt: now,
  });

  const result = await loadLoyaltyProgram(tx);

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.status, "ACTIVE");
});

test("loads PAUSED configuration", async () => {
  const { tx } = createMockTransaction({
    ...program,
    status: "PAUSED",
    launchedAt: now,
    pausedAt: now,
  });

  const result = await loadLoyaltyProgram(tx);

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.status, "PAUSED");
});

test("preserves persisted configuration instead of using defaults", async () => {
  const { tx } = createMockTransaction({
    ...program,
    minimumQualifyingPurchase: 80000,
    rewardMaximumDiscount: 30000,
    version: 2,
  });

  const result = await loadLoyaltyProgram(tx);

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.minimumQualifyingPurchase, 80000);

  assert.equal(result.data.rewardMaximumDiscount, 30000);

  assert.equal(result.data.version, 2);
});

test("propagates lock failures without reading configuration", async () => {
  const { tx, calls } = createMockTransaction(program);

  const failingTx = {
    ...tx,
    $queryRaw: async () => {
      throw new Error("Simulated lock failure");
    },
  } as unknown as Prisma.TransactionClient;

  await assert.rejects(
    () => loadLoyaltyProgram(failingTx),
    /Simulated lock failure/,
  );

  assert.deepEqual(calls, []);
});

test("propagates database read failures", async () => {
  const { tx } = createMockTransaction(program);

  const failingTx = {
    ...tx,
    loyaltyProgram: {
      findUnique: async () => {
        throw new Error("Simulated database failure");
      },
    },
  } as unknown as Prisma.TransactionClient;

  await assert.rejects(
    () => loadLoyaltyProgram(failingTx),
    /Simulated database failure/,
  );
});
