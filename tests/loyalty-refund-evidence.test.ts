import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyRedemption,
  LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  isValidLoyaltyFullRefundEvidence,
  loadLoyaltyRefundEvidence,
  type LoyaltyRefundEvidenceInput,
} from "../src/lib/loyalty/refund-evidence";

const redeemedAt = new Date("2026-11-20T15:00:00.000Z");
const reversedAt = new Date("2026-11-25T15:00:00.000Z");
const now = reversedAt;

const expiresAt = new Date("2026-12-10T15:00:00.000Z");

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

    discountPercent: 10,
    maximumDiscount: 20000,
    minimumPurchase: 60000,

    discountAmount: 10000,
    finalEligibleAmount: 90000,

    protectedCommissionBaseAmount: 0,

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

function createAudit(changes: Partial<LoyaltyAuditLog> = {}): LoyaltyAuditLog {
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
      discountAmount: 10000,
      finalEligibleAmount: 90000,

      protectedCommissionBaseAmount: 0,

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
      rewardType: "WELCOME",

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

type MockOptions = {
  redemptions?: LoyaltyRedemption[];
  audits?: LoyaltyAuditLog[];

  failRead?: string;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const redemptions = structuredClone(
    options.redemptions ?? [createRedemption()],
  );

  const audits = structuredClone(options.audits ?? [createAudit()]);

  function recordRead(name: string) {
    calls.push(name);

    if (options.failRead === name) {
      throw new Error(`Simulated read failure: ${name}`);
    }
  }

  const tx = {
    loyaltyRedemption: {
      findUnique: async (args: {
        where: {
          saleId: number;
        };
      }) => {
        recordRead("FIND_REDEMPTION");

        return structuredClone(
          redemptions.find(
            (redemption) => redemption.saleId === args.where.saleId,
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
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    redemptions,
    audits,
  };
}

const validInput: LoyaltyRefundEvidenceInput = {
  memberId: 1,
  saleId: 500,
  now,
};

function evidence(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyRefundEvidenceInput> = {},
) {
  return loadLoyaltyRefundEvidence(tx, {
    ...validInput,
    ...changes,
  });
}

// Valid refund evidence.

test("accepts matching welcome full-refund evidence", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(createRedemption(), createAudit(), now),
    true,
  );
});

test("accepts matching milestone full-refund evidence", () => {
  const redemption = createRedemption({
    discountPercent: 20,
    maximumDiscount: 40000,

    discountAmount: 20000,
    finalEligibleAmount: 80000,

    protectedCommissionBaseAmount: 20000,
  });

  const original = createAudit();

  const audit = createAudit({
    previousState: {
      ...(original.previousState as Record<string, unknown>),

      discountAmount: 20000,
      finalEligibleAmount: 80000,
      protectedCommissionBaseAmount: 20000,
    } as Prisma.JsonObject,

    metadata: {
      ...(original.metadata as Record<string, unknown>),
      rewardType: "VISIT_MILESTONE",
    } as Prisma.JsonObject,
  });

  assert.equal(isValidLoyaltyFullRefundEvidence(redemption, audit, now), true);
});

test("loads verified full loyalty reversal evidence", async () => {
  const db = createMockTransaction();

  const result = await evidence(db.tx);

  assert.equal(result.status, "VERIFIED_FULL_REVERSAL");

  assert.equal(result.memberId, 1);
  assert.equal(result.saleId, 500);
  assert.equal(result.redemptionId, 20);
  assert.equal(result.rewardId, 100);
  assert.equal(result.reviewReason, null);

  assert.deepEqual(result.reversedAt, reversedAt);
});

test("preserves verified reversal history after reward expiration", async () => {
  const db = createMockTransaction();

  const result = await evidence(db.tx, {
    now: new Date("2027-01-01T15:00:00.000Z"),
  });

  assert.equal(result.status, "VERIFIED_FULL_REVERSAL");
});

test("allows reversal at the current processing timestamp", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption(),
      createAudit(),
      reversedAt,
    ),
    true,
  );
});

// Missing evidence and customer isolation.

test("returns no evidence for sales without redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [],
  });

  const result = await evidence(db.tx);

  assert.equal(result.status, "NO_REFUND_EVIDENCE");
  assert.equal(result.redemptionId, null);
  assert.equal(result.rewardId, null);

  assert.ok(!db.calls.includes("FIND_AUDIT"));
});

test("ordinary completed redemptions are not refunded purchases", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "COMPLETED",
        reversedAt: null,
        reversalReason: null,
      }),
    ],
  });

  const result = await evidence(db.tx);

  assert.equal(result.status, "NO_REFUND_EVIDENCE");
  assert.ok(!db.calls.includes("FIND_AUDIT"));
});

test("does not use another member's refund evidence", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        memberId: 2,
      }),
    ],
  });

  const result = await evidence(db.tx);

  assert.equal(result.status, "NO_REFUND_EVIDENCE");
  assert.equal(result.redemptionId, null);

  assert.ok(!db.calls.includes("FIND_AUDIT"));
});

test("does not use refund evidence from another sale", async () => {
  const db = createMockTransaction();

  const result = await evidence(db.tx, {
    saleId: 999,
  });

  assert.equal(result.status, "NO_REFUND_EVIDENCE");
});

test("review-required redemptions cannot establish a full refund", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        status: "REQUIRES_REVIEW",

        reversedAt: null,
        reversalReason: null,

        reviewReason: "Partial refund",
      }),
    ],
  });

  const result = await evidence(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reviewReason, "REFUND_REDEMPTION_REQUIRES_REVIEW");

  assert.ok(!db.calls.includes("FIND_AUDIT"));
});

test("missing full-refund audits require OWNER review", async () => {
  const db = createMockTransaction({
    audits: [],
  });

  const result = await evidence(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reviewReason, "FULL_REFUND_AUDIT_NOT_FOUND");
});

test("invalid refund evidence requires OWNER review", async () => {
  const db = createMockTransaction({
    audits: [
      createAudit({
        actorUserId: null,
      }),
    ],
  });

  const result = await evidence(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reviewReason, "FULL_REFUND_EVIDENCE_INVALID");
});

test("invalid redemption identifiers require OWNER review", async () => {
  const db = createMockTransaction({
    redemptions: [
      createRedemption({
        idempotencyKey: "invalid-key",
      }),
    ],
  });

  const result = await evidence(db.tx);

  assert.equal(result.status, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reviewReason, "REFUND_REDEMPTION_IDENTITY_MISMATCH");
});

// Refund lifecycle integrity.

test("rejects completed redemptions as full-refund evidence", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption({
        status: "COMPLETED",
      }),
      createAudit(),
      now,
    ),
    false,
  );
});

test("rejects missing reversal timestamps", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption({
        reversedAt: null,
      }),
      createAudit(),
      now,
    ),
    false,
  );
});

test("rejects reversals preceding the original redemption", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption({
        reversedAt: new Date(redeemedAt.getTime() - 1),
      }),
      createAudit(),
      now,
    ),
    false,
  );
});

test("rejects future reversal timestamps", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption({
        reversedAt: new Date(now.getTime() + 1000),
      }),
      createAudit(),
      now,
    ),
    false,
  );
});

test("rejects missing reversal explanations", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption({
        reversalReason: null,
      }),
      createAudit(),
      now,
    ),
    false,
  );
});

test("rejects reversed records with unresolved review requirements", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption({
        reviewReason: "Unresolved correction",
      }),
      createAudit(),
      now,
    ),
    false,
  );
});

// Audit identity and authorization.

test("rejects incorrect reversal audit actions", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption(),
      createAudit({
        action: "REWARD_RESTORED",
      }),
      now,
    ),
    false,
  );
});

test("rejects reversal audits belonging to another member", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption(),
      createAudit({
        memberId: 2,
      }),
      now,
    ),
    false,
  );
});

test("rejects mismatched audit entity types", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption(),
      createAudit({
        entityType: "LoyaltyReward",
      }),
      now,
    ),
    false,
  );
});

test("rejects mismatched audit redemption identifiers", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption(),
      createAudit({
        entityId: 999,
      }),
      now,
    ),
    false,
  );
});

test("requires a valid staff actor identifier", () => {
  for (const actorUserId of [null, 0, -1, 1.5]) {
    assert.equal(
      isValidLoyaltyFullRefundEvidence(
        createRedemption(),
        createAudit({
          actorUserId,
        }),
        now,
      ),
      false,
    );
  }
});

test("rejects inconsistent reversal explanations", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption(),
      createAudit({
        reason: "Different refund reason",
      }),
      now,
    ),
    false,
  );
});

test("rejects incorrect reversal audit identifiers", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption(),
      createAudit({
        idempotencyKey: "invalid-audit-key",
      }),
      now,
    ),
    false,
  );
});

// Original financial snapshot integrity.

test("rejects mismatched original financial values", () => {
  const original = createAudit();

  for (const changes of [
    { eligibleSubtotal: 200000 },
    { discountAmount: 20000 },
    { finalEligibleAmount: 80000 },
    { protectedCommissionBaseAmount: 10000 },
    { rewardId: 999 },
  ]) {
    const audit = createAudit({
      previousState: {
        ...(original.previousState as Record<string, unknown>),
        ...changes,
      } as Prisma.JsonObject,
    });

    assert.equal(
      isValidLoyaltyFullRefundEvidence(createRedemption(), audit, now),
      false,
    );
  }
});

test("rejects mismatched original redemption timestamps", () => {
  const original = createAudit();

  const audit = createAudit({
    previousState: {
      ...(original.previousState as Record<string, unknown>),

      redeemedAt: "2026-11-21T15:00:00.000Z",
    } as Prisma.JsonObject,
  });

  assert.equal(
    isValidLoyaltyFullRefundEvidence(createRedemption(), audit, now),
    false,
  );
});

test("rejects audit snapshots without an original completed redemption", () => {
  const original = createAudit();

  const audit = createAudit({
    previousState: {
      ...(original.previousState as Record<string, unknown>),

      status: "REQUIRES_REVIEW",
    } as Prisma.JsonObject,
  });

  assert.equal(
    isValidLoyaltyFullRefundEvidence(createRedemption(), audit, now),
    false,
  );
});

// Full versus partial refund validation.

test("rejects partial refunds as full-refund evidence", () => {
  const original = createAudit();

  const audit = createAudit({
    newState: {
      ...(original.newState as Record<string, unknown>),

      fullyRefunded: false,
      correctedEligibleAmount: 50000,
    } as Prisma.JsonObject,
  });

  assert.equal(
    isValidLoyaltyFullRefundEvidence(createRedemption(), audit, now),
    false,
  );
});

test("rejects full refunds with remaining eligible revenue", () => {
  const original = createAudit();

  const audit = createAudit({
    newState: {
      ...(original.newState as Record<string, unknown>),

      fullyRefunded: true,
      correctedEligibleAmount: 10000,
    } as Prisma.JsonObject,
  });

  assert.equal(
    isValidLoyaltyFullRefundEvidence(createRedemption(), audit, now),
    false,
  );
});

test("rejects string values masquerading as full-refund flags", () => {
  const original = createAudit();

  const audit = createAudit({
    newState: {
      ...(original.newState as Record<string, unknown>),

      fullyRefunded: "true",
    } as Prisma.JsonObject,
  });

  assert.equal(
    isValidLoyaltyFullRefundEvidence(createRedemption(), audit, now),
    false,
  );
});

test("rejects mismatched refund reversal timestamps", () => {
  const original = createAudit();

  const audit = createAudit({
    newState: {
      ...(original.newState as Record<string, unknown>),

      reversedAt: "2026-11-24T15:00:00.000Z",
    } as Prisma.JsonObject,
  });

  assert.equal(
    isValidLoyaltyFullRefundEvidence(createRedemption(), audit, now),
    false,
  );
});

// Original reward and sale references.

test("rejects mismatched refund metadata", () => {
  const original = createAudit();

  for (const changes of [
    { saleId: 999 },
    { rewardId: 999 },
    { originalRecordedByUserId: 99 },
    { originalProgramVersion: 2 },
    {
      originalRewardExpiresAt: "2027-01-01T15:00:00.000Z",
    },
    { rewardType: "MANUAL" },
  ]) {
    const audit = createAudit({
      metadata: {
        ...(original.metadata as Record<string, unknown>),
        ...changes,
      } as Prisma.JsonObject,
    });

    assert.equal(
      isValidLoyaltyFullRefundEvidence(createRedemption(), audit, now),
      false,
    );
  }
});

test("rejects missing audit snapshots", () => {
  for (const changes of [
    { previousState: null },
    { newState: null },
    { metadata: null },
  ]) {
    assert.equal(
      isValidLoyaltyFullRefundEvidence(
        createRedemption(),
        createAudit(changes),
        now,
      ),
      false,
    );
  }
});

test("rejects malformed audit snapshots", () => {
  for (const changes of [
    { previousState: [] },
    { newState: "REVERSED" },
    { metadata: 500 },
  ]) {
    assert.equal(
      isValidLoyaltyFullRefundEvidence(
        createRedemption(),
        createAudit(changes),
        now,
      ),
      false,
    );
  }
});

// Input validation.

test("rejects invalid lookup identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const changes of [
    { memberId: 0 },
    { saleId: -1 },
    { memberId: 1.5 },
    { saleId: 2_147_483_648 },
  ]) {
    await assert.rejects(
      () => evidence(db.tx, changes),
      /LOYTY_INVALID_REFUND_EVIDENCE_IDENTITY|LOYALTY_INVALID_REFUND_EVIDENCE_IDENTITY/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid lookup timestamps before querying", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      evidence(db.tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_REFUND_EVIDENCE_TIMESTAMP/,
  );

  assert.equal(db.calls.length, 0);
});

test("rejects invalid pure evidence validation timestamps", () => {
  assert.equal(
    isValidLoyaltyFullRefundEvidence(
      createRedemption(),
      createAudit(),
      new Date("invalid"),
    ),
    false,
  );
});

// Database failure propagation.

test("propagates redemption lookup failures", async () => {
  const db = createMockTransaction({
    failRead: "FIND_REDEMPTION",
  });

  await assert.rejects(
    () => evidence(db.tx),
    /Simulated read failure: FIND_REDEMPTION/,
  );
});

test("propagates reversal audit lookup failures", async () => {
  const db = createMockTransaction({
    failRead: "FIND_AUDIT",
  });

  await assert.rejects(
    () => evidence(db.tx),
    /Simulated read failure: FIND_AUDIT/,
  );
});

// Read-only behavior.

test("does not modify existing redemption or audit history", async () => {
  const db = createMockTransaction();

  const before = structuredClone({
    redemptions: db.redemptions,
    audits: db.audits,
  });

  await evidence(db.tx);

  assert.deepEqual(
    {
      redemptions: db.redemptions,
      audits: db.audits,
    },
    before,
  );
});

test("repeated evidence lookups return identical results", async () => {
  const db = createMockTransaction();

  const first = await evidence(db.tx);
  const second = await evidence(db.tx);

  assert.deepEqual(first, second);
});

test("does not mutate the supplied evidence input", async () => {
  const db = createMockTransaction();

  const input = structuredClone(validInput);
  const before = structuredClone(input);

  await loadLoyaltyRefundEvidence(db.tx, input);

  assert.deepEqual(input, before);
});
