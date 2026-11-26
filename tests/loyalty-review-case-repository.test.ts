import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyReviewCase,
  LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import { Prisma as PrismaRuntime } from "../src/generated/prisma/client";

import { recordLoyaltyReviewCase } from "../src/lib/loyalty/review-case-repository";

import {
  prepareLoyaltyReviewCase,
  type LoyaltyReviewCaseInput,
} from "../src/lib/loyalty/review-case-validation";

const now = new Date("2026-11-25T18:00:00.000Z");

function createInput(
  changes: Partial<LoyaltyReviewCaseInput> = {},
): LoyaltyReviewCaseInput {
  return {
    memberId: 1,
    saleId: 500,

    rewardId: 100,
    stampId: null,
    redemptionId: 20,

    type: "WELCOME_REFUND_VERIFICATION",

    reason: "Financial refund verification required",

    correctedEligibleAmount: 0,
    fullyRefunded: true,

    programVersion: 1,
    actorUserId: 8,

    now,

    ...changes,
  };
}

type MockReward = {
  id: number;
  memberId: number;
  type: string;
  status: string;
};

type MockStamp = {
  id: number;
  memberId: number;
  saleId: number | null;
  rewardId: number | null;
  source: string;
};

type MockRedemption = {
  id: number;
  memberId: number;
  rewardId: number;
  saleId: number;
  status: string;
};

type MockOptions = {
  cases?: LoyaltyReviewCase[];
  audits?: LoyaltyAuditLog[];

  actorRole?: string;
  actorActive?: boolean;

  missingActor?: boolean;
  missingProgram?: boolean;
  missingSale?: boolean;
  missingMember?: boolean;

  saleAssociated?: boolean;

  programVersion?: number;

  reward?: MockReward | null;
  stamp?: MockStamp | null;
  redemption?: MockRedemption | null;

  failRead?: string;
  failCaseWrite?: boolean;
  failAuditWrite?: boolean;

  incorrectCreatedCase?: Partial<LoyaltyReviewCase>;
};

function createExistingCase(
  changes: Partial<LoyaltyReviewCase> = {},
  inputChanges: Partial<LoyaltyReviewCaseInput> = {},
): LoyaltyReviewCase {
  return {
    ...prepareLoyaltyReviewCase(createInput(inputChanges)),

    id: 1,

    resolvedAt: null,
    resolvedByUserId: null,
    resolutionNote: null,

    createdAt: now,
    updatedAt: now,

    ...changes,
  };
}

function createReviewAudit(record: LoyaltyReviewCase): LoyaltyAuditLog {
  const metadata = record.metadata as {
    correctedEligibleAmount: number;
    fullyRefunded: boolean;
  };

  return {
    id: 1,
    programId: record.programId,
    memberId: record.memberId,

    action: "REVIEW_REQUIRED",
    actorUserId: record.createdByUserId,

    entityType: "LoyaltyReviewCase",
    entityId: record.id,

    description: "Caso de fidelización pendiente de revisión administrativa.",

    reason: record.reason,

    previousState: null,

    newState: {
      status: "PENDING",
      type: record.type,
    },

    metadata: {
      saleId: record.saleId,
      rewardId: record.rewardId,
      stampId: record.stampId,
      redemptionId: record.redemptionId,
      correctedEligibleAmount: metadata.correctedEligibleAmount,
      fullyRefunded: metadata.fullyRefunded,
    },

    programVersion: record.programVersion,

    idempotencyKey: `loyalty-audit:review-required:${record.id}`,

    createdAt: record.createdAt,
  };
}

function createMockTransaction(options: MockOptions = {}) {
  const cases = structuredClone(options.cases ?? []);

  const audits = structuredClone(options.audits ?? []);

  const calls: string[] = [];

  const reward =
    options.reward === undefined
      ? {
          id: 100,
          memberId: 1,
          type: "WELCOME",
          status: "REDEEMED",
        }
      : options.reward;

  const stamp =
    options.stamp === undefined
      ? {
          id: 5,
          memberId: 1,
          saleId: 500,
          rewardId: 100,
          source: "CHECKOUT",
        }
      : options.stamp;

  const redemption =
    options.redemption === undefined
      ? {
          id: 20,
          memberId: 1,
          rewardId: 100,
          saleId: 500,
          status: "COMPLETED",
        }
      : options.redemption;

  function recordRead(name: string) {
    calls.push(name);

    if (options.failRead === name) {
      throw new Error(`Simulated read failure: ${name}`);
    }
  }

  const tx = {
    user: {
      findUnique: async (args: { where: { id: number } }) => {
        recordRead("FIND_ACTOR");

        if (options.missingActor) {
          return null;
        }

        return {
          id: args.where.id,
          role: options.actorRole ?? "OWNER",
          active: options.actorActive ?? true,
        };
      },
    },

    loyaltyProgram: {
      findUnique: async (args: { where: { id: number } }) => {
        recordRead("FIND_PROGRAM");

        if (options.missingProgram) {
          return null;
        }

        return {
          id: args.where.id,
          version: options.programVersion ?? 1,
        };
      },
    },

    sale: {
      findUnique: async (args: { where: { id: number } }) => {
        recordRead("FIND_SALE");

        if (options.missingSale) {
          return null;
        }

        return {
          id: args.where.id,
        };
      },

      findFirst: async (args: {
        where: {
          id: number;
          OR: unknown[];
        };
      }) => {
        recordRead("FIND_ASSOCIATED_SALE");

        if (options.saleAssociated === false) {
          return null;
        }

        assert.deepEqual(args.where.OR, [
          {
            saleAppointments: {
              some: {
                appointment: {
                  customerId: 10,
                },
              },
            },
          },
          {
            lineItems: {
              some: {
                appointment: {
                  customerId: 10,
                },
              },
            },
          },
        ]);

        return {
          id: args.where.id,
        };
      },
    },

    loyaltyMember: {
      findUnique: async (args: { where: { id: number } }) => {
        recordRead("FIND_MEMBER");

        if (options.missingMember) {
          return null;
        }

        return {
          id: args.where.id,
          customerId: 10,
        };
      },
    },

    loyaltyReward: {
      findUnique: async (args: {
        where: {
          id_memberId: {
            id: number;
            memberId: number;
          };
        };
      }) => {
        recordRead("FIND_REWARD");

        const identity = args.where.id_memberId;

        if (
          !reward ||
          reward.id !== identity.id ||
          reward.memberId !== identity.memberId
        ) {
          return null;
        }

        return structuredClone(reward);
      },
    },

    loyaltyStamp: {
      findUnique: async (args: {
        where: {
          id_memberId: {
            id: number;
            memberId: number;
          };
        };
      }) => {
        recordRead("FIND_STAMP");

        const identity = args.where.id_memberId;

        if (
          !stamp ||
          stamp.id !== identity.id ||
          stamp.memberId !== identity.memberId
        ) {
          return null;
        }

        return structuredClone(stamp);
      },
    },

    loyaltyRedemption: {
      findUnique: async (args: {
        where: {
          id_memberId: {
            id: number;
            memberId: number;
          };
        };
      }) => {
        recordRead("FIND_REDEMPTION");

        const identity = args.where.id_memberId;

        if (
          !redemption ||
          redemption.id !== identity.id ||
          redemption.memberId !== identity.memberId
        ) {
          return null;
        }

        return structuredClone(redemption);
      },
    },

    loyaltyReviewCase: {
      findUnique: async (args: { where: { idempotencyKey: string } }) => {
        recordRead("FIND_REVIEW");

        return structuredClone(
          cases.find(
            (record) => record.idempotencyKey === args.where.idempotencyKey,
          ) ?? null,
        );
      },

      create: async (args: {
        data: ReturnType<typeof prepareLoyaltyReviewCase>;
      }) => {
        calls.push("CREATE_REVIEW");

        if (options.failCaseWrite) {
          throw new Error("Simulated review case write failure");
        }

        if (
          cases.some(
            (record) => record.idempotencyKey === args.data.idempotencyKey,
          )
        ) {
          throw new Error("Simulated duplicate review case");
        }

        const record: LoyaltyReviewCase = {
          ...args.data,

          id: Math.max(0, ...cases.map((item) => item.id)) + 1,

          resolvedAt: null,
          resolvedByUserId: null,
          resolutionNote: null,

          createdAt: now,
          updatedAt: now,

          ...options.incorrectCreatedCase,
        };

        cases.push(record);

        return structuredClone(record);
      },
    },

    loyaltyAuditLog: {
      findUnique: async (args: { where: { idempotencyKey: string } }) => {
        recordRead("FIND_AUDIT");

        return structuredClone(
          audits.find(
            (audit) => audit.idempotencyKey === args.where.idempotencyKey,
          ) ?? null,
        );
      },

      create: async (args: { data: Record<string, unknown> }) => {
        calls.push("CREATE_AUDIT");

        if (options.failAuditWrite) {
          throw new Error("Simulated review audit failure");
        }

        const audit = {
          ...args.data,

          id: audits.length + 1,
          createdAt: now,

          previousState:
            args.data.previousState === PrismaRuntime.DbNull
              ? null
              : args.data.previousState,

          newState:
            args.data.newState === PrismaRuntime.DbNull
              ? null
              : args.data.newState,

          metadata:
            args.data.metadata === PrismaRuntime.DbNull
              ? null
              : args.data.metadata,
        } as unknown as LoyaltyAuditLog;

        audits.push(audit);

        return structuredClone(audit);
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    cases,
    audits,
    calls,
  };
}

function record(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyReviewCaseInput> = {},
) {
  return recordLoyaltyReviewCase(tx, createInput(changes));
}

// Successful review creation.

test("persists a pending welcome refund review", async () => {
  const db = createMockTransaction();

  const result = await record(db.tx);

  assert.equal(result.duplicate, false);
  assert.equal(result.record.status, "PENDING");
  assert.equal(result.record.memberId, 1);
  assert.equal(result.record.saleId, 500);

  assert.equal(db.cases.length, 1);
  assert.equal(db.audits.length, 1);
});

test("preserves the original correction context", async () => {
  const db = createMockTransaction();

  const result = await record(db.tx);

  assert.deepEqual(result.record.metadata, {
    correctedEligibleAmount: 0,
    fullyRefunded: true,
  });
});

test("creates an immutable review-required audit", async () => {
  const db = createMockTransaction();

  const result = await record(db.tx);

  const audit = db.audits[0];

  assert.equal(audit.action, "REVIEW_REQUIRED");
  assert.equal(audit.entityType, "LoyaltyReviewCase");
  assert.equal(audit.entityId, result.record.id);
  assert.equal(audit.actorUserId, 8);
  assert.equal(audit.memberId, 1);

  assert.equal(
    audit.idempotencyKey,
    `loyalty-audit:review-required:${result.record.id}`,
  );
});

test("preserves the correction details in the audit", async () => {
  const db = createMockTransaction();

  await record(db.tx);

  assert.deepEqual(db.audits[0].metadata, {
    saleId: 500,
    rewardId: 100,
    stampId: null,
    redemptionId: 20,
    correctedEligibleAmount: 0,
    fullyRefunded: true,
  });
});

test("creates the review before recording its audit", async () => {
  const db = createMockTransaction();

  await record(db.tx);

  assert.ok(
    db.calls.indexOf("CREATE_REVIEW") < db.calls.indexOf("CREATE_AUDIT"),
  );
});

test("leaves resolution fields empty", async () => {
  const db = createMockTransaction();

  const { record: created } = await record(db.tx);

  assert.equal(created.resolvedAt, null);
  assert.equal(created.resolvedByUserId, null);
  assert.equal(created.resolutionNote, null);
});

// Staff authorization.

test("allows an active OWNER to initiate a review", async () => {
  const db = createMockTransaction({
    actorRole: "OWNER",
  });

  const result = await record(db.tx);

  assert.equal(result.duplicate, false);
});

test("allows an active RECEPTIONIST to initiate a review", async () => {
  const db = createMockTransaction({
    actorRole: "RECEPTIONIST",
  });

  const result = await record(db.tx);

  assert.equal(result.record.status, "PENDING");
});

test("rejects technicians initiating administrative reviews", async () => {
  const db = createMockTransaction({
    actorRole: "TECHNICIAN",
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_ACTOR_NOT_AUTHORIZED/,
  );

  assert.equal(db.cases.length, 0);
});

test("rejects inactive staff actors", async () => {
  const db = createMockTransaction({
    actorActive: false,
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_ACTOR_NOT_AUTHORIZED/,
  );
});

test("rejects nonexistent staff actors", async () => {
  const db = createMockTransaction({
    missingActor: true,
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_ACTOR_NOT_AUTHORIZED/,
  );
});

test("supports trusted automatic review creation", async () => {
  const db = createMockTransaction();

  const result = await record(db.tx, {
    actorUserId: null,
  });

  assert.equal(result.record.createdByUserId, null);
  assert.equal(db.audits[0].actorUserId, null);

  assert.ok(!db.calls.includes("FIND_ACTOR"));
});

test("performs only one staff authorization lookup", async () => {
  const db = createMockTransaction();

  await record(db.tx);

  assert.equal(db.calls.filter((call) => call === "FIND_ACTOR").length, 1);
});

// Program and sale references.

test("rejects missing loyalty program configuration", async () => {
  const db = createMockTransaction({
    missingProgram: true,
  });

  await assert.rejects(() => record(db.tx), /LOYALTY_REVIEW_PROGRAM_NOT_FOUND/);
});

test("rejects outdated program configuration for new cases", async () => {
  const db = createMockTransaction({
    programVersion: 2,
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_PROGRAM_VERSION_MISMATCH/,
  );
});

test("rejects missing triggering sales", async () => {
  const db = createMockTransaction({
    missingSale: true,
  });

  await assert.rejects(() => record(db.tx), /LOYALTY_REVIEW_SALE_NOT_FOUND/);
});

test("rejects missing memberships", async () => {
  const db = createMockTransaction({
    missingMember: true,
  });

  await assert.rejects(() => record(db.tx), /LOYALTY_REVIEW_MEMBER_NOT_FOUND/);
});

test("rejects sales not associated with the affected customer", async () => {
  const db = createMockTransaction({
    saleAssociated: false,
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_SALE_MEMBER_MISMATCH/,
  );
});

test("records ambiguous attribution without an identified member", async () => {
  const db = createMockTransaction();

  const result = await record(db.tx, {
    type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

    memberId: null,
    rewardId: null,
    stampId: null,
    redemptionId: null,
  });

  assert.equal(result.record.memberId, null);
  assert.equal(db.audits[0].memberId, null);

  assert.ok(!db.calls.includes("FIND_MEMBER"));
  assert.ok(!db.calls.includes("FIND_REWARD"));
  assert.ok(!db.calls.includes("FIND_REDEMPTION"));
});

// Reward and redemption integrity.

test("rejects missing reward references", async () => {
  const db = createMockTransaction({
    reward: null,
  });

  await assert.rejects(() => record(db.tx), /LOYALTY_REVIEW_REWARD_MISMATCH/);
});

test("rejects rewards belonging to another member", async () => {
  const db = createMockTransaction({
    reward: {
      id: 100,
      memberId: 2,
      type: "WELCOME",
      status: "REDEEMED",
    },
  });

  await assert.rejects(() => record(db.tx), /LOYALTY_REVIEW_REWARD_MISMATCH/);
});

test("welcome review requires an actual welcome reward", async () => {
  const db = createMockTransaction({
    reward: {
      id: 100,
      memberId: 1,
      type: "VISIT_MILESTONE",
      status: "REDEEMED",
    },
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_EXPECTED_WELCOME_REWARD/,
  );
});

test("rejects missing redemption records", async () => {
  const db = createMockTransaction({
    redemption: null,
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_REDEMPTION_MISMATCH/,
  );
});

test("rejects redemptions belonging to another member", async () => {
  const db = createMockTransaction({
    redemption: {
      id: 20,
      memberId: 2,
      rewardId: 100,
      saleId: 500,
      status: "COMPLETED",
    },
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_REDEMPTION_MISMATCH/,
  );
});

test("rejects mismatched redemption reward references", async () => {
  const db = createMockTransaction({
    redemption: {
      id: 20,
      memberId: 1,
      rewardId: 101,
      saleId: 500,
      status: "COMPLETED",
    },
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_REDEMPTION_REWARD_MISMATCH/,
  );
});

test("rejects unrelated redemption sales in welcome reviews", async () => {
  const db = createMockTransaction({
    redemption: {
      id: 20,
      memberId: 1,
      rewardId: 100,
      saleId: 501,
      status: "COMPLETED",
    },
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_REDEMPTION_SALE_MISMATCH/,
  );
});

// Invalidated redeemed milestone rewards.

function milestoneOptions(changes: MockOptions = {}): MockOptions {
  return {
    reward: {
      id: 100,
      memberId: 1,
      type: "VISIT_MILESTONE",
      status: "REDEEMED",
    },

    stamp: {
      id: 5,
      memberId: 1,
      saleId: 500,
      rewardId: 100,
      source: "CHECKOUT",
    },

    redemption: {
      id: 20,
      memberId: 1,
      rewardId: 100,
      saleId: 501,
      status: "COMPLETED",
    },

    ...changes,
  };
}

function recordInvalidatedMilestone(tx: Prisma.TransactionClient) {
  return record(tx, {
    type: "REDEEMED_REWARD_INVALIDATED",
    stampId: 5,
  });
}

test("supports legitimate cross-sale invalidated reward reviews", async () => {
  const db = createMockTransaction(milestoneOptions());

  const result = await recordInvalidatedMilestone(db.tx);

  assert.equal(result.record.type, "REDEEMED_REWARD_INVALIDATED");

  assert.equal(result.record.saleId, 500);
  assert.equal(result.record.redemptionId, 20);
});

test("rejects invalidated reward reviews for unused rewards", async () => {
  const db = createMockTransaction(
    milestoneOptions({
      reward: {
        id: 100,
        memberId: 1,
        type: "VISIT_MILESTONE",
        status: "AVAILABLE",
      },
    }),
  );

  await assert.rejects(
    () => recordInvalidatedMilestone(db.tx),
    /LOYALTY_REVIEW_EXPECTED_REDEEMED_MILESTONE/,
  );
});

test("rejects missing invalidated stamp references", async () => {
  const db = createMockTransaction(
    milestoneOptions({
      stamp: null,
    }),
  );

  await assert.rejects(
    () => recordInvalidatedMilestone(db.tx),
    /LOYALTY_REVIEW_STAMP_MISMATCH/,
  );
});

test("rejects stamps belonging to another member", async () => {
  const db = createMockTransaction(
    milestoneOptions({
      stamp: {
        id: 5,
        memberId: 2,
        saleId: 500,
        rewardId: 100,
        source: "CHECKOUT",
      },
    }),
  );

  await assert.rejects(
    () => recordInvalidatedMilestone(db.tx),
    /LOYALTY_REVIEW_STAMP_MISMATCH/,
  );
});

test("rejects stamps belonging to unrelated sales", async () => {
  const db = createMockTransaction(
    milestoneOptions({
      stamp: {
        id: 5,
        memberId: 1,
        saleId: 999,
        rewardId: 100,
        source: "CHECKOUT",
      },
    }),
  );

  await assert.rejects(
    () => recordInvalidatedMilestone(db.tx),
    /LOYALTY_REVIEW_STAMP_SALE_MISMATCH/,
  );
});

test("rejects stamps linked to a different reward", async () => {
  const db = createMockTransaction(
    milestoneOptions({
      stamp: {
        id: 5,
        memberId: 1,
        saleId: 500,
        rewardId: 101,
        source: "CHECKOUT",
      },
    }),
  );

  await assert.rejects(
    () => recordInvalidatedMilestone(db.tx),
    /LOYALTY_REVIEW_STAMP_REWARD_MISMATCH/,
  );
});

test("rejects reversed redemptions as effective reward usage", async () => {
  const db = createMockTransaction(
    milestoneOptions({
      redemption: {
        id: 20,
        memberId: 1,
        rewardId: 100,
        saleId: 501,
        status: "REVERSED",
      },
    }),
  );

  await assert.rejects(
    () => recordInvalidatedMilestone(db.tx),
    /LOYALTY_REVIEW_EXPECTED_EFFECTIVE_REDEMPTION/,
  );
});

test("accepts existing review-required effective redemptions", async () => {
  const db = createMockTransaction(
    milestoneOptions({
      redemption: {
        id: 20,
        memberId: 1,
        rewardId: 100,
        saleId: 501,
        status: "REQUIRES_REVIEW",
      },
    }),
  );

  const result = await recordInvalidatedMilestone(db.tx);

  assert.equal(result.duplicate, false);
});

// Manual stamp review.

test("supports manual stamps without an original sale reference", async () => {
  const db = createMockTransaction({
    stamp: {
      id: 5,
      memberId: 1,
      saleId: null,
      rewardId: null,
      source: "MANUAL_ADJUSTMENT",
    },
  });

  const result = await record(db.tx, {
    type: "MANUAL_STAMP_REVIEW",
    stampId: 5,
    rewardId: null,
    redemptionId: null,
  });

  assert.equal(result.record.stampId, 5);
});

test("rejects ordinary checkout stamps in manual review cases", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      record(db.tx, {
        type: "MANUAL_STAMP_REVIEW",
        stampId: 5,
        rewardId: null,
        redemptionId: null,
      }),
    /LOYALTY_REVIEW_EXPECTED_MANUAL_STAMP/,
  );
});

// Duplicate case protection.

test("identical retries do not duplicate review cases or audits", async () => {
  const db = createMockTransaction();

  const first = await record(db.tx);
  const second = await record(db.tx);

  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);

  assert.deepEqual(first.record, second.record);

  assert.equal(db.cases.length, 1);
  assert.equal(db.audits.length, 1);
});

test("retries preserve the original explanation and staff actor", async () => {
  const db = createMockTransaction();

  const first = await record(db.tx);

  const second = await record(db.tx, {
    reason: "Different explanation",
    actorUserId: 9,
  });

  assert.equal(second.duplicate, true);
  assert.deepEqual(second.record, first.record);
});

test("retries preserve the original configuration version", async () => {
  const db = createMockTransaction();

  const first = await record(db.tx);

  const second = await record(db.tx, {
    programVersion: 2,
  });

  assert.equal(second.duplicate, true);

  assert.equal(second.record.programVersion, first.record.programVersion);
});

test("duplicate requests do not reopen resolved cases", async () => {
  const existing = createExistingCase({
    status: "RESOLVED",
    resolvedByUserId: 8,
    resolvedAt: now,
    resolutionNote: "Reviewed by OWNER",
  });

  const db = createMockTransaction({
    cases: [existing],
    audits: [createReviewAudit(existing)],
  });

  const result = await record(db.tx);

  assert.equal(result.duplicate, true);
  assert.deepEqual(result.record, existing);

  assert.ok(!db.calls.includes("CREATE_REVIEW"));
});

test("duplicate requests do not reopen dismissed cases", async () => {
  const existing = createExistingCase({
    status: "DISMISSED",
    resolvedByUserId: 8,
    resolvedAt: now,
    resolutionNote: "No additional action required",
  });

  const db = createMockTransaction({
    cases: [existing],
    audits: [createReviewAudit(existing)],
  });

  const result = await record(db.tx);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.status, "DISMISSED");
});

test("duplicate requests still require staff authorization", async () => {
  const db = createMockTransaction({
    cases: [createExistingCase()],
    actorActive: false,
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_ACTOR_NOT_AUTHORIZED/,
  );
});

test("rejects conflicting existing review metadata", async () => {
  const db = createMockTransaction({
    cases: [
      createExistingCase({
        metadata: {
          correctedEligibleAmount: 50000,
          fullyRefunded: false,
        },
      }),
    ],
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_IDEMPOTENCY_CONFLICT/,
  );
});

test("rejects conflicting existing case ownership", async () => {
  const db = createMockTransaction({
    cases: [
      createExistingCase({
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_IDEMPOTENCY_CONFLICT/,
  );
});

test("different partial correction amounts create separate review cases", async () => {
  const db = createMockTransaction();

  await record(db.tx, {
    type: "PARTIAL_REFUND",
    fullyRefunded: false,
    correctedEligibleAmount: 50000,
  });

  await record(db.tx, {
    type: "PARTIAL_REFUND",
    fullyRefunded: false,
    correctedEligibleAmount: 40000,
  });

  assert.equal(db.cases.length, 2);
  assert.equal(db.audits.length, 2);
});

// Failure propagation and write validation.

test("rejects invalid inputs before database queries", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => record(db.tx, { saleId: 0 }),
    /LOYALTY_INVALID_REVIEW_SALE_ID/,
  );

  assert.equal(db.calls.length, 0);
});

test("propagates required database read failures", async () => {
  for (const name of [
    "FIND_ACTOR",
    "FIND_REVIEW",
    "FIND_PROGRAM",
    "FIND_SALE",
    "FIND_MEMBER",
    "FIND_ASSOCIATED_SALE",
    "FIND_REWARD",
    "FIND_REDEMPTION",
  ]) {
    const db = createMockTransaction({
      failRead: name,
    });

    await assert.rejects(
      () => record(db.tx),
      new RegExp(`Simulated read failure: ${name}`),
    );

    assert.equal(db.cases.length, 0);
  }
});

test("propagates stamp lookup failures", async () => {
  const db = createMockTransaction(
    milestoneOptions({
      failRead: "FIND_STAMP",
    }),
  );

  await assert.rejects(
    () => recordInvalidatedMilestone(db.tx),
    /Simulated read failure: FIND_STAMP/,
  );
});

test("propagates review case creation failures", async () => {
  const db = createMockTransaction({
    failCaseWrite: true,
  });

  await assert.rejects(
    () => record(db.tx),
    /Simulated review case write failure/,
  );

  assert.equal(db.audits.length, 0);
});

test("propagates review audit failures to the caller", async () => {
  const db = createMockTransaction({
    failAuditWrite: true,
  });

  await assert.rejects(() => record(db.tx), /Simulated review audit failure/);
});

test("rejects unexpected persisted case statuses", async () => {
  const db = createMockTransaction({
    incorrectCreatedCase: {
      status: "RESOLVED",
    },
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_WRITE_MISMATCH/,
  );
});

test("rejects unexpectedly modified persisted explanations", async () => {
  const db = createMockTransaction({
    incorrectCreatedCase: {
      reason: "Unexpected explanation",
    },
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_WRITE_MISMATCH/,
  );
});

test("rejects unexpected resolution fields during creation", async () => {
  const db = createMockTransaction({
    incorrectCreatedCase: {
      resolvedAt: now,
    },
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_WRITE_MISMATCH/,
  );
});

test("does not mutate the supplied review case input", async () => {
  const db = createMockTransaction();

  const input = createInput();
  const before = structuredClone(input);

  await recordLoyaltyReviewCase(db.tx, input);

  assert.deepEqual(input, before);
});
// Duplicate review audit integrity.

test("rejects duplicate reviews without original audit evidence", async () => {
  const db = createMockTransaction({
    cases: [createExistingCase()],
    audits: [],
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_AUDIT_NOT_FOUND/,
  );

  assert.ok(!db.calls.includes("CREATE_REVIEW"));
  assert.ok(!db.calls.includes("CREATE_AUDIT"));
});

test("rejects duplicate reviews with incorrect audit ownership", async () => {
  const existing = createExistingCase();

  const audit = createReviewAudit(existing);

  audit.memberId = 2;

  const db = createMockTransaction({
    cases: [existing],
    audits: [audit],
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_AUDIT_MISMATCH/,
  );
});

test("rejects duplicate reviews with incorrect audit entity references", async () => {
  const existing = createExistingCase();

  const audit = createReviewAudit(existing);

  audit.entityId = 999;

  const db = createMockTransaction({
    cases: [existing],
    audits: [audit],
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_AUDIT_MISMATCH/,
  );
});

test("rejects duplicate reviews with altered audit financial context", async () => {
  const existing = createExistingCase();

  const audit = createReviewAudit(existing);

  audit.metadata = {
    saleId: 500,
    rewardId: 100,
    stampId: null,
    redemptionId: 20,

    correctedEligibleAmount: 50000,
    fullyRefunded: false,
  };

  const db = createMockTransaction({
    cases: [existing],
    audits: [audit],
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_AUDIT_MISMATCH/,
  );
});

test("rejects duplicate reviews with altered audit explanations", async () => {
  const existing = createExistingCase();

  const audit = createReviewAudit(existing);

  audit.reason = "Unexpected explanation";

  const db = createMockTransaction({
    cases: [existing],
    audits: [audit],
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_AUDIT_MISMATCH/,
  );
});

test("rejects duplicate reviews with incorrect original audit actors", async () => {
  const existing = createExistingCase();

  const audit = createReviewAudit(existing);

  audit.actorUserId = 999;

  const db = createMockTransaction({
    cases: [existing],
    audits: [audit],
  });

  await assert.rejects(
    () => record(db.tx),
    /LOYALTY_REVIEW_CASE_AUDIT_MISMATCH/,
  );
});

test("propagates duplicate audit lookup failures", async () => {
  const existing = createExistingCase();

  const db = createMockTransaction({
    cases: [existing],
    audits: [createReviewAudit(existing)],
    failRead: "FIND_AUDIT",
  });

  await assert.rejects(
    () => record(db.tx),
    /Simulated read failure: FIND_AUDIT/,
  );
});

test("valid duplicate requests preserve the original case and audit", async () => {
  const db = createMockTransaction();

  await record(db.tx);

  const before = structuredClone({
    cases: db.cases,
    audits: db.audits,
  });

  const result = await record(db.tx, {
    actorUserId: 9,
    programVersion: 2,
    reason: "Repeated administrative request",
  });

  assert.equal(result.duplicate, true);

  assert.deepEqual(
    {
      cases: db.cases,
      audits: db.audits,
    },
    before,
  );

  assert.equal(db.calls.filter((call) => call === "CREATE_REVIEW").length, 1);

  assert.equal(db.calls.filter((call) => call === "CREATE_AUDIT").length, 1);
});
