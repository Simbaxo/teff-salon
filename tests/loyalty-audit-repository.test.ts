import assert from "node:assert/strict";
import { test } from "node:test";

import { Prisma, type LoyaltyAuditLog } from "../src/generated/prisma/client";

import {
  appendLoyaltyAudit,
  isSameLoyaltyAuditEvent,
  type LoyaltyAuditInput,
  type LoyaltyAuditSnapshot,
} from "../src/lib/loyalty/audit-repository";

const now = new Date("2026-11-25T15:00:00.000Z");

const input: LoyaltyAuditInput = {
  memberId: 10,
  action: "STAMP_EARNED",
  actorUserId: 1,
  entityType: "LoyaltyStamp",
  entityId: 100,
  description: "Sello acumulado por compra elegible.",
  reason: null,
  previousState: null,
  newState: {
    status: "AVAILABLE",
    qualifyingAmount: 80000,
  },
  metadata: {
    saleId: 1052,
    customerId: 20,
  },
  programVersion: 1,
  idempotencyKey: "loyalty-audit:stamp-earned:1052:10",
};

const existing: LoyaltyAuditLog = {
  id: 500,
  programId: 1,
  memberId: 10,
  action: "STAMP_EARNED",
  actorUserId: 1,
  entityType: "LoyaltyStamp",
  entityId: 100,
  description: input.description,
  reason: null,
  previousState: null,
  newState: {
    status: "AVAILABLE",
    qualifyingAmount: 80000,
  },
  metadata: {
    saleId: 1052,
    customerId: 20,
  },
  programVersion: 1,
  idempotencyKey: input.idempotencyKey,
  createdAt: now,
};

function createMockTransaction(storedAudit: LoyaltyAuditLog | null = null) {
  const calls: string[] = [];

  const createdData: Record<string, unknown>[] = [];

  const audits = new Map<string, LoyaltyAuditLog>();

  if (storedAudit) {
    audits.set(storedAudit.idempotencyKey, structuredClone(storedAudit));
  }

  let nextId = storedAudit ? storedAudit.id + 1 : existing.id;

  const tx = {
    loyaltyAuditLog: {
      findUnique: async (args: {
        where: {
          idempotencyKey: string;
        };
      }) => {
        calls.push("FIND_AUDIT");

        const key = args.where.idempotencyKey;

        assert.equal(typeof key, "string");
        assert.ok(key.trim().length > 0);

        const record = audits.get(key);

        return record ? structuredClone(record) : null;
      },

      create: async (args: { data: Record<string, unknown> }) => {
        calls.push("CREATE_AUDIT");

        createdData.push(args.data);

        const key = args.data.idempotencyKey;

        assert.equal(typeof key, "string");

        const idempotencyKey = key as string;

        if (audits.has(idempotencyKey)) {
          throw new Error("Simulated duplicate audit idempotency key");
        }

        const record = {
          ...args.data,

          id: nextId++,

          previousState:
            args.data.previousState === Prisma.DbNull
              ? null
              : args.data.previousState,

          newState:
            args.data.newState === Prisma.DbNull ? null : args.data.newState,

          metadata:
            args.data.metadata === Prisma.DbNull ? null : args.data.metadata,

          createdAt: now,
        } as unknown as LoyaltyAuditLog;

        audits.set(idempotencyKey, structuredClone(record));

        return structuredClone(record);
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    createdData,
  };
}

test("creates a new audit event", async () => {
  const { tx, calls } = createMockTransaction();

  const result = await appendLoyaltyAudit(tx, input);

  assert.equal(result.duplicate, false);
  assert.deepEqual(result.record, existing);

  assert.deepEqual(calls, ["FIND_AUDIT", "CREATE_AUDIT"]);
});

test("uses the singleton program identifier", async () => {
  const { tx, createdData } = createMockTransaction();

  await appendLoyaltyAudit(tx, input);

  assert.equal(createdData[0].programId, 1);
});

test("preserves the program version", async () => {
  const { tx, createdData } = createMockTransaction();

  await appendLoyaltyAudit(tx, input);

  assert.equal(createdData[0].programVersion, 1);
});

test("preserves the actor user identifier", async () => {
  const { tx, createdData } = createMockTransaction();

  await appendLoyaltyAudit(tx, input);

  assert.equal(createdData[0].actorUserId, 1);
});

test("supports automatic events without a staff actor", async () => {
  const { tx, createdData } = createMockTransaction();

  await appendLoyaltyAudit(tx, {
    ...input,
    actorUserId: null,
  });

  assert.equal(createdData[0].actorUserId, null);
});

test("uses database NULL for absent snapshots", async () => {
  const { tx, createdData } = createMockTransaction();

  await appendLoyaltyAudit(tx, {
    ...input,
    previousState: null,
    newState: null,
    metadata: undefined,
  });

  assert.equal(createdData[0].previousState, Prisma.DbNull);

  assert.equal(createdData[0].newState, Prisma.DbNull);

  assert.equal(createdData[0].metadata, Prisma.DbNull);
});

test("preserves explicitly constructed JSON snapshots", async () => {
  const { tx, createdData } = createMockTransaction();

  await appendLoyaltyAudit(tx, input);

  assert.deepEqual(createdData[0].newState, input.newState);

  assert.deepEqual(createdData[0].metadata, input.metadata);
});

test("recognizes identical audit events", () => {
  assert.equal(isSameLoyaltyAuditEvent(existing, input), true);
});

test("ignores JSON object property ordering", () => {
  assert.equal(
    isSameLoyaltyAuditEvent(existing, {
      ...input,
      newState: {
        qualifyingAmount: 80000,
        status: "AVAILABLE",
      },
      metadata: {
        customerId: 20,
        saleId: 1052,
      },
    }),
    true,
  );
});

test("returns the existing audit record on an identical retry", async () => {
  const { tx, calls } = createMockTransaction(existing);

  const result = await appendLoyaltyAudit(tx, input);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.id, 500);

  assert.deepEqual(calls, ["FIND_AUDIT"]);
});

test("rejects conflicting financial snapshots", async () => {
  const { tx, calls } = createMockTransaction(existing);

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        newState: {
          status: "AVAILABLE",
          qualifyingAmount: 95000,
        },
      }),
    /LOYALTY_AUDIT_IDEMPOTENCY_CONFLICT/,
  );

  assert.deepEqual(calls, ["FIND_AUDIT"]);
});

test("rejects conflicting member identifiers", async () => {
  const { tx } = createMockTransaction(existing);

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        memberId: 20,
      }),
    /LOYALTY_AUDIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting audit actions", async () => {
  const { tx } = createMockTransaction(existing);

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        action: "STAMP_REVERSED",
      }),
    /LOYALTY_AUDIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting actor identifiers", async () => {
  const { tx } = createMockTransaction(existing);

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        actorUserId: 2,
      }),
    /LOYALTY_AUDIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting program versions", async () => {
  const { tx } = createMockTransaction(existing);

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        programVersion: 2,
      }),
    /LOYALTY_AUDIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting descriptions", async () => {
  const { tx } = createMockTransaction(existing);

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        description: "Different event.",
      }),
    /LOYALTY_AUDIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects invalid identifiers before querying", async () => {
  const { tx, calls } = createMockTransaction();

  for (const memberId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(
      () =>
        appendLoyaltyAudit(tx, {
          ...input,
          memberId,
        }),
      /LOYALTY_INVALID_AUDIT_ID/,
    );
  }

  assert.deepEqual(calls, []);
});

test("rejects invalid program versions", async () => {
  const { tx } = createMockTransaction();

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        programVersion: 0,
      }),
    /LOYALTY_INVALID_AUDIT_PROGRAM_VERSION/,
  );
});

test("rejects unsupported audit actions", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        action: "INVALID" as LoyaltyAuditInput["action"],
      }),
    /LOYALTY_INVALID_AUDIT_ACTION/,
  );

  assert.deepEqual(calls, []);
});

test("rejects empty descriptions", async () => {
  const { tx } = createMockTransaction();

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        description: "   ",
      }),
    /LOYALTY_INVALID_AUDIT_TEXT/,
  );
});

test("rejects invalid idempotency keys", async () => {
  const { tx } = createMockTransaction();

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        idempotencyKey: "invalid key",
      }),
    /LOYALTY_INVALID_AUDIT_IDEMPOTENCY_KEY/,
  );
});

test("rejects sensitive snapshot fields", async () => {
  const { tx, calls } = createMockTransaction();

  for (const key of [
    "otp",
    "codeHash",
    "tokenHash",
    "sessionToken",
    "password",
    "verifiedPhone",
    "email",
    "api_key",
    "verification_code",
  ]) {
    await assert.rejects(
      () =>
        appendLoyaltyAudit(tx, {
          ...input,
          metadata: {
            [key]: "sensitive-value",
          },
        }),
      /LOYALTY_SENSITIVE_AUDIT_FIELD/,
    );
  }

  assert.deepEqual(calls, []);
});

test("rejects nested snapshot objects", async () => {
  const { tx } = createMockTransaction();

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        metadata: {
          nested: {
            amount: 80000,
          },
        } as unknown as LoyaltyAuditSnapshot,
      }),
    /LOYALTY_INVALID_AUDIT_SNAPSHOT/,
  );
});

test("rejects nonfinite snapshot numbers", async () => {
  const { tx } = createMockTransaction();

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        metadata: {
          amount: Infinity,
        },
      }),
    /LOYALTY_INVALID_AUDIT_SNAPSHOT/,
  );
});

test("rejects oversized snapshot values", async () => {
  const { tx } = createMockTransaction();

  await assert.rejects(
    () =>
      appendLoyaltyAudit(tx, {
        ...input,
        metadata: {
          note: "a".repeat(501),
        },
      }),
    /LOYALTY_AUDIT_SNAPSHOT_TOO_LARGE/,
  );
});

test("propagates database read failures", async () => {
  const tx = {
    loyaltyAuditLog: {
      findUnique: async () => {
        throw new Error("Simulated database read failure");
      },
    },
  } as unknown as Prisma.TransactionClient;

  await assert.rejects(
    () => appendLoyaltyAudit(tx, input),
    /Simulated database read failure/,
  );
});

test("propagates database write failures", async () => {
  const tx = {
    loyaltyAuditLog: {
      findUnique: async () => null,

      create: async () => {
        throw new Error("Simulated database write failure");
      },
    },
  } as unknown as Prisma.TransactionClient;

  await assert.rejects(
    () => appendLoyaltyAudit(tx, input),
    /Simulated database write failure/,
  );
});

test("does not mutate the supplied audit input", async () => {
  const original = JSON.stringify(input);

  const { tx } = createMockTransaction();

  await appendLoyaltyAudit(tx, input);

  assert.equal(JSON.stringify(input), original);
});
// Stamp recovery audit support.

test("accepts the stamp recovery audit action", async () => {
  const { tx } = createMockTransaction();

  const result = await appendLoyaltyAudit(tx, {
    ...input,

    action: "STAMP_RECOVERED",

    entityType: "LoyaltyStamp",
    entityId: 10,

    description: "Sello recuperado después de revocar una recompensa.",

    reason: "Reward revoked",

    previousState: {
      status: "CONSUMED",
      rewardId: 100,
    },

    newState: {
      status: "AVAILABLE",
      rewardId: null,
    },

    metadata: {
      revokedRewardId: 100,
    },

    idempotencyKey: "loyalty-audit:stamp-recovered:100:10",
  });

  assert.equal(result.duplicate, false);
  assert.equal(result.record.action, "STAMP_RECOVERED");
  assert.equal(result.record.entityType, "LoyaltyStamp");
  assert.equal(result.record.entityId, 10);
});

test("preserves the previous reward association during stamp recovery", async () => {
  const { tx } = createMockTransaction();

  const result = await appendLoyaltyAudit(tx, {
    ...input,

    action: "STAMP_RECOVERED",

    entityType: "LoyaltyStamp",
    entityId: 10,

    previousState: {
      status: "CONSUMED",
      rewardId: 100,
      consumedAt: "2026-11-20T15:00:00.000Z",
    },

    newState: {
      status: "AVAILABLE",
      rewardId: null,
      consumedAt: null,
    },

    metadata: {
      revokedRewardId: 100,
    },

    idempotencyKey: "loyalty-audit:stamp-recovered:100:10",
  });

  assert.deepEqual(result.record.previousState, {
    status: "CONSUMED",
    rewardId: 100,
    consumedAt: "2026-11-20T15:00:00.000Z",
  });

  assert.deepEqual(result.record.newState, {
    status: "AVAILABLE",
    rewardId: null,
    consumedAt: null,
  });

  assert.deepEqual(result.record.metadata, {
    revokedRewardId: 100,
  });
});

test("recognizes identical stamp recovery audit retries", async () => {
  const recoveryInput = {
    ...input,

    action: "STAMP_RECOVERED" as const,

    entityType: "LoyaltyStamp",
    entityId: 10,

    previousState: {
      status: "CONSUMED",
      rewardId: 100,
    },

    newState: {
      status: "AVAILABLE",
      rewardId: null,
    },

    idempotencyKey: "loyalty-audit:stamp-recovered:100:10",
  };

  const first = createMockTransaction();

  const created = await appendLoyaltyAudit(first.tx, recoveryInput);

  const second = createMockTransaction(created.record);

  const repeated = await appendLoyaltyAudit(second.tx, recoveryInput);

  assert.equal(repeated.duplicate, true);
  assert.deepEqual(repeated.record, created.record);
});

test("rejects conflicting stamp recovery audit snapshots", async () => {
  const recoveryInput = {
    ...input,

    action: "STAMP_RECOVERED" as const,

    entityType: "LoyaltyStamp",
    entityId: 10,

    previousState: {
      status: "CONSUMED",
      rewardId: 100,
    },

    newState: {
      status: "AVAILABLE",
      rewardId: null,
    },

    idempotencyKey: "loyalty-audit:stamp-recovered:100:10",
  };

  const first = createMockTransaction();

  const created = await appendLoyaltyAudit(first.tx, recoveryInput);

  const second = createMockTransaction(created.record);

  await assert.rejects(
    () =>
      appendLoyaltyAudit(second.tx, {
        ...recoveryInput,

        previousState: {
          status: "CONSUMED",
          rewardId: 999,
        },
      }),
    /LOYALTY_AUDIT_IDEMPOTENCY_CONFLICT/,
  );
});

test("supports separate recovery events for the same stamp", async () => {
  const first = createMockTransaction();

  const firstRecovery = await appendLoyaltyAudit(first.tx, {
    ...input,

    action: "STAMP_RECOVERED",

    entityType: "LoyaltyStamp",
    entityId: 10,

    previousState: {
      status: "CONSUMED",
      rewardId: 100,
    },

    newState: {
      status: "AVAILABLE",
      rewardId: null,
    },

    idempotencyKey: "loyalty-audit:stamp-recovered:100:10",
  });

  const second = createMockTransaction(firstRecovery.record);

  const secondRecovery = await appendLoyaltyAudit(second.tx, {
    ...input,

    action: "STAMP_RECOVERED",

    entityType: "LoyaltyStamp",
    entityId: 10,

    previousState: {
      status: "CONSUMED",
      rewardId: 101,
    },

    newState: {
      status: "AVAILABLE",
      rewardId: null,
    },

    idempotencyKey: "loyalty-audit:stamp-recovered:101:10",
  });

  assert.equal(secondRecovery.duplicate, false);

  assert.notEqual(
    firstRecovery.record.idempotencyKey,
    secondRecovery.record.idempotencyKey,
  );
});
