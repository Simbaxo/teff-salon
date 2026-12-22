import assert from "node:assert/strict";

import { resolveLoyaltyReviewCase } from "../src/lib/loyalty/review-resolution";

import {
  prepareLoyaltyReviewResolution,
  getLoyaltyReviewResolutionAuditKey,
  type LoyaltyReviewResolutionInput,
} from "../src/lib/loyalty/review-resolution-validation";
import { test } from "node:test";

import type {
  LoyaltyMember,
  LoyaltyReward,
  LoyaltyRedemption,
  LoyaltyStamp,
} from "../src/generated/prisma/client";

import { recordLoyaltyReviewCase } from "../src/lib/loyalty/review-case-repository";

import type { LoyaltyReviewCaseInput } from "../src/lib/loyalty/review-case-validation";

import {
  createLoyaltyTestDatabase,
  type LoyaltyTestSale,
  type LoyaltyTestTransactionOptions,
} from "./helpers/loyalty-transaction";

const enrolledAt = new Date("2026-11-01T15:00:00.000Z");

const redeemedAt = new Date("2026-11-20T15:00:00.000Z");

const expiresAt = new Date("2026-12-01T15:00:00.000Z");

const now = new Date("2026-11-25T18:00:00.000Z");

function createMember(): LoyaltyMember {
  return {
    id: 1,
    customerId: 10,

    status: "ACTIVE",

    verifiedPhone: "+573001234567",
    phoneVerifiedAt: enrolledAt,

    enrolledAt,

    enrollmentSource: null,
    enrollmentSourceConsentVersion: null,
    enrollmentSourceConsentAt: null,
    lastQualifyingVisitAt: redeemedAt,

    termsAcceptedAt: enrolledAt,
    termsVersion: "1.0",

    privacyPolicyAcceptedAt: enrolledAt,
    privacyPolicyVersion: "1.0",

    whatsappConsent: false,
    whatsappConsentUpdatedAt: null,
    appointmentWhatsappPreferencePhone: null,
    appointmentWhatsappConsentAt: null,

    suspendedAt: null,
    suspensionReason: null,

    createdAt: enrolledAt,
    updatedAt: redeemedAt,
  };
}

function createReward(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
  return {
    id: 100,
    memberId: 1,

    type: "WELCOME",
    status: "REDEEMED",

    discountPercent: 10,
    maximumDiscount: 20000,
    minimumPurchase: 60000,

    protectTechnicianCommissions: false,

    programVersion: 1,
    requiredStamps: 0,

    earnedAt: enrolledAt,
    issuedAt: enrolledAt,

    expiresAt,
    validityDays: 30,

    redeemedAt,
    expiredAt: null,
    revokedAt: null,

    reason: null,

    idempotencyKey: "loyalty-welcome:1",

    createdAt: enrolledAt,
    updatedAt: redeemedAt,

    ...changes,
  };
}

function createRedemption(
  changes: Partial<LoyaltyRedemption> = {},
): LoyaltyRedemption {
  return {
    id: 20,
    memberId: 1,
    rewardId: 100,
    saleId: 500,

    status: "COMPLETED",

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

    reversedAt: null,
    reversalReason: null,
    reviewReason: null,

    idempotencyKey: "loyalty-redemption:checkout:500",

    createdAt: redeemedAt,
    updatedAt: redeemedAt,

    ...changes,
  };
}

function createSale(
  id = 500,
  customerId = 10,
  discountTotal = 10000,
): LoyaltyTestSale {
  const appointment = {
    customerId,

    customer: {
      name: "Test Customer",
    },
  };

  return {
    id,

    subtotal: 100000,
    discountTotal,
    finalTotal: 100000 - discountTotal,

    saleAppointments: [{ appointment }],

    lineItems: [
      {
        itemType: "SERVICE",
        unitPrice: 100000,
        appointment,
      },
    ],
  };
}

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

type InitialState = NonNullable<
  Parameters<typeof createLoyaltyTestDatabase>[1]
>;

function createDatabase(changes: InitialState = {}) {
  return createLoyaltyTestDatabase(createMember(), {
    rewards: [createReward()],
    redemptions: [createRedemption()],
    sales: [createSale()],

    ...changes,
  });
}

type TestDatabase = ReturnType<typeof createDatabase>;

function record(
  db: TestDatabase,
  changes: Partial<LoyaltyReviewCaseInput> = {},
  options: LoyaltyTestTransactionOptions = {},
) {
  const input = createInput(changes);

  return db.transaction(
    input.now,
    (tx) => recordLoyaltyReviewCase(tx, input),
    options,
  );
}

// Successful transactional review creation.

test("commits a review case and its audit together", async () => {
  const db = createDatabase();

  const result = await record(db);

  assert.equal(result.duplicate, false);
  assert.equal(result.record.status, "PENDING");

  const state = db.snapshot();

  assert.equal(state.reviewCases.length, 1);
  assert.equal(state.audits.length, 1);

  assert.equal(state.audits[0].action, "REVIEW_REQUIRED");

  assert.equal(state.audits[0].entityId, result.record.id);

  assert.equal(db.calls.at(-1), "COMMIT");
});

test("persists review cases before creating their audits", async () => {
  const db = createDatabase();

  await record(db);

  assert.ok(
    db.calls.indexOf("CREATE_REVIEW_CASE") <
      db.calls.indexOf("AUDIT:REVIEW_REQUIRED"),
  );

  assert.ok(
    db.calls.indexOf("AUDIT:REVIEW_REQUIRED") < db.calls.indexOf("COMMIT"),
  );
});

test("preserves all original loyalty and financial records", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await record(db);

  const after = db.snapshot();

  assert.deepEqual(after.member, before.member);
  assert.deepEqual(after.stamps, before.stamps);
  assert.deepEqual(after.visits, before.visits);
  assert.deepEqual(after.rewards, before.rewards);
  assert.deepEqual(after.redemptions, before.redemptions);
  assert.deepEqual(after.sales, before.sales);
});

test("welcome review does not reactivate the original reward", async () => {
  const db = createDatabase();

  await record(db);

  const state = db.snapshot();

  assert.equal(state.rewards[0].status, "REDEEMED");
  assert.equal(state.redemptions[0].status, "COMPLETED");

  assert.equal(state.rewards[0].protectTechnicianCommissions, false);
});

test("records partial refund review without adjusting financial records", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  const result = await record(db, {
    type: "PARTIAL_REFUND",

    fullyRefunded: false,
    correctedEligibleAmount: 50000,
  });

  assert.equal(result.record.type, "PARTIAL_REFUND");

  assert.deepEqual(result.record.metadata, {
    correctedEligibleAmount: 50000,
    fullyRefunded: false,
  });

  assert.deepEqual(db.snapshot().sales, before.sales);

  assert.deepEqual(db.snapshot().redemptions, before.redemptions);
});

test("records ambiguous attribution without assigning an unknown member", async () => {
  const db = createDatabase();

  const result = await record(db, {
    type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

    memberId: null,
    rewardId: null,
    stampId: null,
    redemptionId: null,
  });

  assert.equal(result.record.memberId, null);
  assert.equal(result.record.status, "PENDING");

  assert.equal(db.snapshot().audits[0].memberId, null);
});

// Staff authorization.

test("allows an active receptionist to create a pending review", async () => {
  const db = createDatabase();

  const result = await record(db, {
    actorUserId: 7,
  });

  assert.equal(result.record.createdByUserId, 7);

  assert.equal(result.record.status, "PENDING");
});

test("rejects inactive staff without committing review records", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      record(
        db,
        {},
        {
          reviewActors: [
            {
              id: 8,
              role: "OWNER",
              active: false,
            },
          ],
        },
      ),
    /LOYALTY_REVIEW_ACTOR_NOT_AUTHORIZED/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rejects technician review creation without committing changes", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      record(
        db,
        {},
        {
          reviewActors: [
            {
              id: 8,
              role: "TECHNICIAN",
              active: true,
            },
          ],
        },
      ),
    /LOYALTY_REVIEW_ACTOR_NOT_AUTHORIZED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects nonexistent staff accounts", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      record(db, {
        actorUserId: 999,
      }),
    /LOYALTY_REVIEW_ACTOR_NOT_AUTHORIZED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("supports trusted automatic review creation", async () => {
  const db = createDatabase();

  const result = await record(db, {
    actorUserId: null,
  });

  assert.equal(result.record.createdByUserId, null);

  assert.equal(db.snapshot().audits[0].actorUserId, null);

  assert.ok(!db.calls.includes("FIND_REVIEW_ACTOR"));
});

// Database relationship integrity.

test("rejects unrelated triggering sales without writing a review", async () => {
  const db = createDatabase({
    sales: [createSale(500, 20)],
  });

  const before = db.snapshot();

  await assert.rejects(() => record(db), /LOYALTY_REVIEW_SALE_MEMBER_MISMATCH/);

  assert.deepEqual(db.snapshot(), before);
});

test("rejects missing triggering sales", async () => {
  const db = createDatabase({
    sales: [],
  });

  await assert.rejects(() => record(db), /LOYALTY_REVIEW_SALE_NOT_FOUND/);

  assert.equal(db.snapshot().reviewCases.length, 0);
});

test("rejects outdated configuration versions for new reviews", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      record(
        db,
        {},
        {
          reviewProgramVersion: 2,
        },
      ),
    /LOYALTY_REVIEW_PROGRAM_VERSION_MISMATCH/,
  );

  assert.equal(db.snapshot().reviewCases.length, 0);
});

test("rejects foreign reward ownership", async () => {
  const db = createDatabase({
    rewards: [
      createReward({
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(() => record(db), /LOYALTY_REVIEW_REWARD_MISMATCH/);

  assert.equal(db.snapshot().reviewCases.length, 0);
});

test("rejects foreign redemption ownership", async () => {
  const db = createDatabase({
    redemptions: [
      createRedemption({
        memberId: 2,
      }),
    ],
  });

  await assert.rejects(() => record(db), /LOYALTY_REVIEW_REDEMPTION_MISMATCH/);

  assert.equal(db.snapshot().reviewCases.length, 0);
});

// Cross-sale invalidated milestone rewards.

function createMilestoneDatabase() {
  const earnedAt = new Date("2026-11-10T15:00:00.000Z");

  const stampEarnedAt = new Date("2026-11-05T15:00:00.000Z");

  const milestoneExpiresAt = new Date("2027-01-09T15:00:00.000Z");

  const stamp: LoyaltyStamp = {
    id: 5,
    memberId: 1,
    saleId: 500,
    rewardId: 100,

    status: "CONSUMED",
    source: "CHECKOUT",

    visitDate: "2026-11-05",

    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,

    programVersion: 1,

    earnedAt: stampEarnedAt,
    issuedAt: stampEarnedAt,

    consumedAt: earnedAt,

    expiredAt: null,
    reversedAt: null,
    reason: null,

    idempotencyKey: "loyalty-stamp:1:500",

    createdAt: stampEarnedAt,
    updatedAt: earnedAt,
  };

  return createDatabase({
    stamps: [stamp],

    rewards: [
      createReward({
        type: "VISIT_MILESTONE",

        discountPercent: 20,
        maximumDiscount: 40000,

        protectTechnicianCommissions: true,

        requiredStamps: 5,

        earnedAt,
        issuedAt: earnedAt,

        expiresAt: milestoneExpiresAt,
        validityDays: 60,

        idempotencyKey: "loyalty-milestone:1:1-2-3-4-5",
      }),
    ],

    redemptions: [
      createRedemption({
        saleId: 501,

        discountPercent: 20,
        maximumDiscount: 40000,

        discountAmount: 20000,
        finalEligibleAmount: 80000,

        protectedCommissionBaseAmount: 20000,

        rewardExpiresAt: milestoneExpiresAt,

        idempotencyKey: "loyalty-redemption:checkout:501",
      }),
    ],

    sales: [createSale(500, 10, 0), createSale(501, 10, 20000)],
  });
}

test("commits legitimate cross-sale invalidated reward reviews", async () => {
  const db = createMilestoneDatabase();

  const before = db.snapshot();

  const result = await record(db, {
    type: "REDEEMED_REWARD_INVALIDATED",
    stampId: 5,

    reason: "Consumed stamp requires administrative review",
  });

  assert.equal(result.record.saleId, 500);
  assert.equal(result.record.stampId, 5);
  assert.equal(result.record.rewardId, 100);
  assert.equal(result.record.redemptionId, 20);

  assert.equal(db.snapshot().redemptions[0].saleId, 501);

  assert.deepEqual(db.snapshot().stamps, before.stamps);

  assert.deepEqual(db.snapshot().rewards, before.rewards);

  assert.deepEqual(db.snapshot().redemptions, before.redemptions);

  assert.equal(db.calls.at(-1), "COMMIT");
});

// Transaction rollback.

test("rolls back when review case creation fails", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      record(
        db,
        {},
        {
          failReviewCaseWrite: true,
        },
      ),
    /Simulated review case write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back review creation when audit creation fails", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      record(
        db,
        {},
        {
          failAuditAction: "REVIEW_REQUIRED",
        },
      ),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back review and audit after a subsequent transaction failure", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      db.transaction(now, async (tx) => {
        await recordLoyaltyReviewCase(tx, createInput());

        throw new Error("Simulated subsequent transaction failure");
      }),
    /Simulated subsequent transaction failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("cross-sale review audit failures preserve all original records", async () => {
  const db = createMilestoneDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      record(
        db,
        {
          type: "REDEEMED_REWARD_INVALIDATED",
          stampId: 5,
        },
        {
          failAuditAction: "REVIEW_REQUIRED",
        },
      ),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
});

// Retry and duplicate protection.

test("successfully retries review creation after a failed transaction", async () => {
  const db = createDatabase();

  await assert.rejects(() =>
    record(
      db,
      {},
      {
        failAuditAction: "REVIEW_REQUIRED",
      },
    ),
  );

  const result = await record(db);

  assert.equal(result.duplicate, false);

  assert.equal(db.snapshot().reviewCases.length, 1);

  assert.equal(db.snapshot().audits.length, 1);
});

test("duplicate committed requests do not create additional cases or audits", async () => {
  const db = createDatabase();

  const first = await record(db);

  const before = db.snapshot();

  const second = await record(db);

  assert.equal(second.duplicate, true);
  assert.deepEqual(second.record, first.record);
  assert.deepEqual(db.snapshot(), before);
});

test("later retries preserve the original staff actor and explanation", async () => {
  const db = createDatabase();

  const first = await record(db);

  const before = db.snapshot();

  const second = await record(db, {
    actorUserId: 9,
    reason: "Repeated administrative request",

    now: new Date("2026-11-26T18:00:00.000Z"),
  });

  assert.equal(second.duplicate, true);

  assert.deepEqual(second.record, first.record);
  assert.deepEqual(db.snapshot(), before);
});

test("duplicate requests remain subject to staff authorization", async () => {
  const db = createDatabase();

  await record(db);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      record(
        db,
        {},
        {
          reviewActors: [
            {
              id: 8,
              role: "OWNER",
              active: false,
            },
          ],
        },
      ),
    /LOYALTY_REVIEW_ACTOR_NOT_AUTHORIZED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("different correction amounts produce separate administrative cases", async () => {
  const db = createDatabase();

  const first = await record(db, {
    type: "PARTIAL_REFUND",

    fullyRefunded: false,
    correctedEligibleAmount: 50000,
  });

  const second = await record(db, {
    type: "PARTIAL_REFUND",

    fullyRefunded: false,
    correctedEligibleAmount: 40000,
  });

  assert.notEqual(first.record.id, second.record.id);

  assert.equal(db.snapshot().reviewCases.length, 2);

  assert.equal(db.snapshot().audits.length, 2);
});

test("rejects existing review cases without their original audit evidence", async () => {
  const original = createDatabase();

  await record(original);

  const db = createDatabase({
    reviewCases: original.snapshot().reviewCases,

    audits: [],
  });

  const before = db.snapshot();

  await assert.rejects(() => record(db), /LOYALTY_REVIEW_CASE_AUDIT_NOT_FOUND/);

  assert.deepEqual(db.snapshot(), before);
});

test("rejects existing review cases with inconsistent audit evidence", async () => {
  const original = createDatabase();

  await record(original);

  const state = original.snapshot();

  state.audits[0].entityId = 999;

  const db = createDatabase({
    reviewCases: state.reviewCases,
    audits: state.audits,
  });

  const before = db.snapshot();

  await assert.rejects(() => record(db), /LOYALTY_REVIEW_CASE_AUDIT_MISMATCH/);

  assert.deepEqual(db.snapshot(), before);
});

test("duplicate requests never reopen resolved administrative cases", async () => {
  const original = createDatabase();

  await record(original);

  const state = original.snapshot();

  const resolved = {
    ...state.reviewCases[0],

    status: "RESOLVED" as const,

    resolvedByUserId: 8,
    resolvedAt: now,

    resolutionNote: "Reviewed by OWNER",
  };

  const db = createDatabase({
    reviewCases: [resolved],
    audits: state.audits,
  });

  const before = db.snapshot();

  const result = await record(db);

  assert.equal(result.duplicate, true);
  assert.equal(result.record.status, "RESOLVED");

  assert.deepEqual(db.snapshot(), before);
});

// OWNER-only review resolution.

const resolutionAt = new Date("2026-11-26T18:00:00.000Z");

function createResolutionInput(
  changes: Partial<LoyaltyReviewResolutionInput> = {},
): LoyaltyReviewResolutionInput {
  return {
    caseId: 1,
    actorUserId: 8,

    status: "RESOLVED",

    resolutionNote: "Administrative review completed.",

    now: resolutionAt,

    ...changes,
  };
}

async function createPendingReviewDatabase() {
  const db = createDatabase();

  await record(db);

  return db;
}

async function createPreviouslyResolvedReviewDatabase() {
  const original = await createPendingReviewDatabase();

  const state = original.snapshot();

  const record = state.reviewCases[0];

  record.status = "RESOLVED";
  record.resolvedByUserId = 8;
  record.resolvedAt = resolutionAt;
  record.resolutionNote = "Administrative review completed.";
  record.updatedAt = resolutionAt;

  state.audits.push({
    id: Math.max(0, ...state.audits.map((audit) => audit.id)) + 1,

    programId: record.programId,
    memberId: record.memberId,

    action: "MANUAL_ADJUSTMENT",

    actorUserId: 8,

    entityType: "LoyaltyReviewCase",
    entityId: record.id,

    description: "Cierre administrativo de un caso de TEFF Rewards.",

    reason: record.resolutionNote,

    previousState: {
      status: "PENDING",
      resolvedAt: null,
      resolvedByUserId: null,
    },

    newState: {
      status: "RESOLVED",
      resolvedAt: resolutionAt.toISOString(),
      resolvedByUserId: 8,
    },

    metadata: {
      operation: "REVIEW_CASE_RESOLUTION",

      saleId: record.saleId,
      rewardId: record.rewardId,
      stampId: record.stampId,
      redemptionId: record.redemptionId,

      originalProgramVersion: record.programVersion,

      financialAdjustmentPerformed: false,
      rewardAdjustmentPerformed: false,
    },

    programVersion: record.programVersion,

    idempotencyKey: getLoyaltyReviewResolutionAuditKey(record.id),

    createdAt: resolutionAt,
  });

  return createDatabase({
    reviewCases: state.reviewCases,
    audits: state.audits,
  });
}

function resolveReview(
  db: TestDatabase,
  changes: Partial<LoyaltyReviewResolutionInput> = {},
  options: LoyaltyTestTransactionOptions = {},
) {
  const input = createResolutionInput(changes);

  return db.transaction(
    input.now,
    (tx) => resolveLoyaltyReviewCase(tx, input),
    options,
  );
}

// Resolution input validation.

test("prepares a valid administrative resolution", () => {
  const result = prepareLoyaltyReviewResolution(createResolutionInput());

  assert.equal(result.caseId, 1);
  assert.equal(result.status, "RESOLVED");
  assert.equal(result.resolvedByUserId, 8);

  assert.deepEqual(result.resolvedAt, resolutionAt);
});

test("supports administrative dismissal", () => {
  const result = prepareLoyaltyReviewResolution(
    createResolutionInput({
      status: "DISMISSED",
    }),
  );

  assert.equal(result.status, "DISMISSED");
});

test("normalizes resolution note whitespace", () => {
  const result = prepareLoyaltyReviewResolution(
    createResolutionInput({
      resolutionNote: "  Review completed.  ",
    }),
  );

  assert.equal(result.resolutionNote, "Review completed.");
});

test("generates one permanent resolution audit identifier", () => {
  assert.equal(
    getLoyaltyReviewResolutionAuditKey(1),
    "loyalty-audit:review-resolution:1",
  );
});

test("rejects invalid review resolution identifiers", () => {
  for (const caseId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () => prepareLoyaltyReviewResolution(createResolutionInput({ caseId })),
      /LOYALTY_INVALID_REVIEW_CASE_ID/,
    );
  }
});

test("rejects invalid resolution actor identifiers", () => {
  for (const actorUserId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    assert.throws(
      () =>
        prepareLoyaltyReviewResolution(
          createResolutionInput({
            actorUserId,
          }),
        ),
      /LOYALTY_INVALID_REVIEW_RESOLUTION_ACTOR/,
    );
  }
});

test("rejects attempts to reopen a case through resolution", () => {
  assert.throws(
    () =>
      prepareLoyaltyReviewResolution(
        createResolutionInput({
          status: "PENDING" as LoyaltyReviewResolutionInput["status"],
        }),
      ),
    /LOYALTY_INVALID_REVIEW_RESOLUTION_STATUS/,
  );
});

test("rejects empty resolution notes", () => {
  for (const resolutionNote of ["", " ", "\n\t"]) {
    assert.throws(
      () =>
        prepareLoyaltyReviewResolution(
          createResolutionInput({
            resolutionNote,
          }),
        ),
      /LOYALTY_INVALID_REVIEW_RESOLUTION_NOTE/,
    );
  }
});

test("rejects excessively long resolution notes", () => {
  assert.throws(
    () =>
      prepareLoyaltyReviewResolution(
        createResolutionInput({
          resolutionNote: "a".repeat(1001),
        }),
      ),
    /LOYALTY_INVALID_REVIEW_RESOLUTION_NOTE/,
  );
});

test("accepts the maximum supported resolution note length", () => {
  const resolutionNote = "a".repeat(1000);

  const result = prepareLoyaltyReviewResolution(
    createResolutionInput({
      resolutionNote,
    }),
  );

  assert.equal(result.resolutionNote, resolutionNote);
});

test("rejects invalid resolution timestamps", () => {
  assert.throws(
    () =>
      prepareLoyaltyReviewResolution(
        createResolutionInput({
          now: new Date("invalid"),
        }),
      ),
    /LOYALTY_INVALID_REVIEW_RESOLUTION_TIMESTAMP/,
  );
});

test("resolution preparation does not mutate its input", () => {
  const input = createResolutionInput();

  const before = structuredClone(input);

  prepareLoyaltyReviewResolution(input);

  assert.deepEqual(input, before);
});

// Successful administrative resolution.

// TODO: Re-enable after verified closure is implemented.
test.skip("allows an active OWNER to resolve a pending case", async () => {
  const db = await createPendingReviewDatabase();

  const result = await resolveReview(db);

  assert.equal(result.duplicate, false);
  assert.equal(result.record.status, "RESOLVED");

  assert.equal(result.record.resolvedByUserId, 8);

  assert.deepEqual(result.record.resolvedAt, resolutionAt);

  assert.equal(db.calls.at(-1), "COMMIT");
});

// TODO: Re-enable after verified closure is implemented.
test.skip("allows an active OWNER to dismiss a pending case", async () => {
  const db = await createPendingReviewDatabase();

  const result = await resolveReview(db, {
    status: "DISMISSED",

    resolutionNote: "No additional action required.",
  });

  assert.equal(result.record.status, "DISMISSED");

  assert.equal(db.snapshot().reviewCases[0].status, "DISMISSED");
});

// TODO: Re-enable after verified closure is implemented.
test.skip("preserves original immutable review case evidence", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot().reviewCases[0];

  await resolveReview(db);

  const after = db.snapshot().reviewCases[0];

  assert.deepEqual(after, {
    ...before,

    status: "RESOLVED",
    resolvedByUserId: 8,
    resolvedAt: resolutionAt,

    resolutionNote: "Administrative review completed.",

    updatedAt: resolutionAt,
  });
});

// TODO: Re-enable after verified closure is implemented.
test.skip("creates a permanent administrative resolution audit", async () => {
  const db = await createPendingReviewDatabase();

  const result = await resolveReview(db);

  const audit = result.audit;

  assert.equal(audit.action, "MANUAL_ADJUSTMENT");
  assert.equal(audit.entityType, "LoyaltyReviewCase");
  assert.equal(audit.entityId, result.record.id);
  assert.equal(audit.actorUserId, 8);

  assert.equal(audit.idempotencyKey, "loyalty-audit:review-resolution:1");

  assert.deepEqual(audit.previousState, {
    status: "PENDING",
    resolvedAt: null,
    resolvedByUserId: null,
  });

  assert.deepEqual(audit.newState, {
    status: "RESOLVED",

    resolvedAt: resolutionAt.toISOString(),

    resolvedByUserId: 8,
  });
});

// TODO: Re-enable after verified closure is implemented.
test.skip("preserves original and current program versions during resolution", async () => {
  const db = await createPendingReviewDatabase();

  const result = await resolveReview(
    db,
    {},
    {
      reviewProgramVersion: 2,
    },
  );

  assert.equal(result.record.programVersion, 1);
  assert.equal(result.audit.programVersion, 2);

  assert.deepEqual(result.audit.metadata, {
    operation: "REVIEW_CASE_RESOLUTION",

    saleId: 500,
    rewardId: 100,
    stampId: null,
    redemptionId: 20,

    originalProgramVersion: 1,

    financialAdjustmentPerformed: false,
    rewardAdjustmentPerformed: false,
  });
});

// TODO: Re-enable after verified closure is implemented.
test.skip("updates the review before writing its resolution audit", async () => {
  const db = await createPendingReviewDatabase();

  await resolveReview(db);

  assert.ok(
    db.calls.indexOf("UPDATE_REVIEW_CASE") <
      db.calls.indexOf("AUDIT:MANUAL_ADJUSTMENT"),
  );
});

// TODO: Re-enable after verified closure is implemented.
test.skip("administrative closure never independently modifies financial or loyalty balances", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await resolveReview(db);

  const after = db.snapshot();

  assert.deepEqual(after.member, before.member);
  assert.deepEqual(after.sales, before.sales);
  assert.deepEqual(after.stamps, before.stamps);
  assert.deepEqual(after.visits, before.visits);
  assert.deepEqual(after.rewards, before.rewards);

  assert.deepEqual(after.redemptions, before.redemptions);
});

// TODO: Re-enable after verified closure is implemented.
test.skip("closing a welcome review does not restore its reward", async () => {
  const db = await createPendingReviewDatabase();

  await resolveReview(db);

  const state = db.snapshot();

  assert.equal(state.rewards[0].status, "REDEEMED");

  assert.equal(state.redemptions[0].status, "COMPLETED");
});

// OWNER authorization.

test("rejects receptionists attempting to resolve reviews", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(db, {
        actorUserId: 7,
      }),
    /LOYALTY_REVIEW_RESOLUTION_NOT_AUTHORIZED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects technicians attempting to resolve reviews", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(
        db,
        {},
        {
          reviewActors: [
            {
              id: 8,
              role: "TECHNICIAN",
              active: true,
            },
          ],
        },
      ),
    /LOYALTY_REVIEW_RESOLUTION_NOT_AUTHORIZED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects inactive OWNER accounts", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(
        db,
        {},
        {
          reviewActors: [
            {
              id: 8,
              role: "OWNER",
              active: false,
            },
          ],
        },
      ),
    /LOYALTY_REVIEW_RESOLUTION_NOT_AUTHORIZED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects nonexistent resolution actors", async () => {
  const db = await createPendingReviewDatabase();

  await assert.rejects(
    () =>
      resolveReview(db, {
        actorUserId: 999,
      }),
    /LOYALTY_REVIEW_RESOLUTION_NOT_AUTHORIZED/,
  );
});

test("rejects missing review cases", async () => {
  const db = createDatabase();

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CASE_NOT_FOUND/,
  );
});

test("rejects resolution timestamps preceding case creation", async () => {
  const db = await createPendingReviewDatabase();

  await assert.rejects(
    () =>
      resolveReview(db, {
        now: new Date("2026-11-24T18:00:00.000Z"),
      }),
    /LOYALTY_REVIEW_RESOLUTION_BEFORE_CREATION/,
  );
});

// Original evidence integrity.

test("rejects resolution without original review audit evidence", async () => {
  const original = await createPendingReviewDatabase();

  const db = createDatabase({
    reviewCases: original.snapshot().reviewCases,

    audits: [],
  });

  const before = db.snapshot();

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CASE_AUDIT_NOT_FOUND/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects resolution with inconsistent original audit evidence", async () => {
  const original = await createPendingReviewDatabase();

  const state = original.snapshot();

  state.audits[0].entityId = 999;

  const db = createDatabase({
    reviewCases: state.reviewCases,
    audits: state.audits,
  });

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CASE_AUDIT_MISMATCH/,
  );
});

test("rejects malformed persisted review metadata", async () => {
  const original = await createPendingReviewDatabase();

  const state = original.snapshot();

  state.reviewCases[0].metadata = null;

  const db = createDatabase({
    reviewCases: state.reviewCases,
    audits: state.audits,
  });

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_INVALID_REVIEW_CASE_METADATA/,
  );
});

// Transaction rollback.

// TODO: Re-enable after verified closure is implemented.
test.skip("rolls back administrative resolution when updating the case fails", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(
        db,
        {},
        {
          failReviewCaseUpdate: true,
        },
      ),
    /Simulated review case update failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

// TODO: Re-enable after verified closure is implemented.
test.skip("rolls back administrative resolution on conditional update conflict", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(
        db,
        {},
        {
          reviewCaseUpdateConflict: true,
        },
      ),
    /LOYALTY_REVIEW_RESOLUTION_CONFLICT/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

// TODO: Re-enable after verified closure is implemented.
test.skip("rolls back case closure when resolution auditing fails", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(
        db,
        {},
        {
          failAuditAction: "MANUAL_ADJUSTMENT",
        },
      ),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.snapshot().reviewCases[0].status, "PENDING");

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

// TODO: Re-enable after verified closure is implemented.
test.skip("successfully retries resolution after a failed transaction", async () => {
  const db = await createPendingReviewDatabase();

  await assert.rejects(() =>
    resolveReview(
      db,
      {},
      {
        failAuditAction: "MANUAL_ADJUSTMENT",
      },
    ),
  );

  const result = await resolveReview(db);

  assert.equal(result.duplicate, false);
  assert.equal(result.record.status, "RESOLVED");

  assert.equal(db.snapshot().audits.length, 2);
});

// Duplicate resolution protection.

test("identical resolution retries preserve the original timestamp and audit", async () => {
  const db = await createPreviouslyResolvedReviewDatabase();

  const first = {
    record: db.snapshot().reviewCases[0],
    audit: db.snapshot().audits[1],
  };

  const before = db.snapshot();

  const second = await resolveReview(db, {
    now: new Date("2026-11-27T18:00:00.000Z"),
  });

  assert.equal(second.duplicate, true);
  assert.deepEqual(second.record, first.record);
  assert.deepEqual(second.audit, first.audit);

  assert.deepEqual(db.snapshot(), before);
});

test("rejects changing a resolved case to dismissed", async () => {
  const db = await createPreviouslyResolvedReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(db, {
        status: "DISMISSED",
      }),
    /LOYALTY_REVIEW_CASE_ALREADY_CLOSED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects modifying the original resolution explanation", async () => {
  const db = await createPreviouslyResolvedReviewDatabase();

  await assert.rejects(
    () =>
      resolveReview(db, {
        resolutionNote: "Changed administrative explanation.",
      }),
    /LOYALTY_REVIEW_CASE_ALREADY_CLOSED/,
  );
});

test("rejects replacing the original resolving OWNER", async () => {
  const db = await createPreviouslyResolvedReviewDatabase();

  await assert.rejects(
    () =>
      resolveReview(db, {
        actorUserId: 9,
      }),
    /LOYALTY_REVIEW_CASE_ALREADY_CLOSED/,
  );
});

test("duplicate resolution still requires active OWNER authorization", async () => {
  const db = await createPreviouslyResolvedReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(
        db,
        {},
        {
          reviewActors: [
            {
              id: 8,
              role: "OWNER",
              active: false,
            },
          ],
        },
      ),
    /LOYALTY_REVIEW_RESOLUTION_NOT_AUTHORIZED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects closed cases without original resolution audits", async () => {
  const original = await createPreviouslyResolvedReviewDatabase();

  const state = original.snapshot();

  const db = createDatabase({
    reviewCases: state.reviewCases,

    audits: state.audits.filter((audit) => audit.action === "REVIEW_REQUIRED"),
  });

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_RESOLUTION_AUDIT_NOT_FOUND/,
  );
});

test("rejects closed cases with inconsistent resolution audits", async () => {
  const original = await createPreviouslyResolvedReviewDatabase();

  const state = original.snapshot();

  state.audits[1].actorUserId = 999;

  const db = createDatabase({
    reviewCases: state.reviewCases,
    audits: state.audits,
  });

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_RESOLUTION_AUDIT_MISMATCH/,
  );
});

// TODO: Re-enable after verified closure is implemented.
test.skip("preserves the original creation audit during administrative resolution", async () => {
  const db = await createPendingReviewDatabase();

  const originalAudit = db.snapshot().audits[0];

  await resolveReview(db);

  assert.deepEqual(db.snapshot().audits[0], originalAudit);

  assert.equal(db.snapshot().audits.length, 2);
});

// Fail-closed administrative resolution safeguards.

test("active OWNER cannot resolve an unverified welcome refund case", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED:FINANCIAL_REFUND_VERIFICATION/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("active OWNER cannot dismiss an unverified welcome refund case", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(db, {
        status: "DISMISSED",
        resolutionNote: "No further action required.",
      }),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED:FINANCIAL_REFUND_VERIFICATION/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("administrative explanations do not establish financial refund evidence", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(db, {
        resolutionNote: "I confirm that the refund was verified and completed.",
      }),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("failed administrative closure preserves pending status", async () => {
  const db = await createPendingReviewDatabase();

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  const review = db.snapshot().reviewCases[0];

  assert.equal(review.status, "PENDING");
  assert.equal(review.resolvedAt, null);
  assert.equal(review.resolvedByUserId, null);
  assert.equal(review.resolutionNote, null);
});

test("unverified closure never attempts a review status update", async () => {
  const db = await createPendingReviewDatabase();

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  assert.ok(!db.calls.includes("UPDATE_REVIEW_CASE"));
});

test("unverified closure never creates a resolution audit", async () => {
  const db = await createPendingReviewDatabase();

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  const state = db.snapshot();

  assert.equal(state.audits.length, 1);
  assert.equal(state.audits[0].action, "REVIEW_REQUIRED");

  assert.ok(!db.calls.includes("AUDIT:MANUAL_ADJUSTMENT"));
});

test("failed closure preserves the original immutable creation audit", async () => {
  const db = await createPendingReviewDatabase();

  const originalAudit = db.snapshot().audits[0];

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  assert.deepEqual(db.snapshot().audits[0], originalAudit);
});

test("repeated unverified closure attempts preserve all original records", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  for (let attempt = 0; attempt < 3; attempt++) {
    await assert.rejects(
      () => resolveReview(db),
      /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
    );
  }

  assert.deepEqual(db.snapshot(), before);
});

test("a different authorized OWNER cannot bypass closure verification", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(db, {
        actorUserId: 9,
      }),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("configuration revisions cannot bypass closure verification", async () => {
  const db = await createPendingReviewDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      resolveReview(
        db,
        {},
        {
          reviewProgramVersion: 2,
        },
      ),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("failed administrative closure does not restore the welcome reward", async () => {
  const db = await createPendingReviewDatabase();

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  const state = db.snapshot();

  assert.equal(state.rewards[0].status, "REDEEMED");

  assert.equal(state.redemptions[0].status, "COMPLETED");

  assert.equal(state.rewards[0].protectTechnicianCommissions, false);
});

test("failed closure preserves restrictions across subsequent transactions", async () => {
  const { loadLoyaltyReviewRestrictions, isLoyaltyRewardRestricted } =
    await import("../src/lib/loyalty/review-restrictions");

  const db = await createPendingReviewDatabase();

  const before = await db.transaction(resolutionAt, (tx) =>
    loadLoyaltyReviewRestrictions(tx, {
      memberId: 1,
    }),
  );

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  const after = await db.transaction(resolutionAt, (tx) =>
    loadLoyaltyReviewRestrictions(tx, {
      memberId: 1,
    }),
  );

  assert.deepEqual(after, before);

  assert.equal(isLoyaltyRewardRestricted(after, 100), true);

  assert.equal(after.blockWelcomeIssuance, true);
});

test("failed closure preserves restrictions from multiple pending cases", async () => {
  const { loadLoyaltyReviewRestrictions } =
    await import("../src/lib/loyalty/review-restrictions");

  const db = await createPendingReviewDatabase();

  await record(db, {
    type: "INCONSISTENT_ACTIVITY",

    rewardId: null,
    redemptionId: null,

    correctedEligibleAmount: 50000,
    fullyRefunded: false,
  });

  const before = db.snapshot();

  await assert.rejects(
    () => resolveReview(db),
    /LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED/,
  );

  assert.deepEqual(db.snapshot(), before);

  const restrictions = await db.transaction(resolutionAt, (tx) =>
    loadLoyaltyReviewRestrictions(tx, {
      memberId: 1,
    }),
  );

  assert.deepEqual(restrictions.pendingCaseIds, [1, 2]);

  assert.equal(restrictions.blockWelcomeIssuance, true);

  assert.equal(restrictions.blockStampAccumulation, true);

  assert.equal(restrictions.blockMilestoneIssuance, true);

  assert.equal(restrictions.blockAllRedemptions, true);
});
