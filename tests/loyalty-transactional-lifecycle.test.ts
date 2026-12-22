import assert from "node:assert/strict";

import type { LoyaltyReviewCase } from "../src/generated/prisma/client";

import {
  prepareLoyaltyReviewCase,
  type LoyaltyReviewCaseInput,
} from "../src/lib/loyalty/review-case-validation";
import { test } from "node:test";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import { accumulateLoyaltyStamp } from "../src/lib/loyalty/stamp-accumulation";

import { issueAvailableLoyaltyMilestones } from "../src/lib/loyalty/milestone-issuance";

import { issueLoyaltyWelcomeReward } from "../src/lib/loyalty/welcome-issuance";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
} from "../src/lib/loyalty/types";

import {
  createLoyaltyTestDatabase,
  type LoyaltyTestTransactionOptions,
} from "./helpers/loyalty-transaction";

const enrolledAt = new Date("2026-11-01T15:00:00.000Z");

const program: LoyaltyProgramConfig = {
  id: LOYALTY_PROGRAM_ID,
  ...LOYALTY_DEFAULTS,
  status: "ACTIVE",
  launchedAt: enrolledAt,
  pausedAt: null,
  createdAt: enrolledAt,
  updatedAt: enrolledAt,
};

const member: LoyaltyMemberRecord = {
  id: 1,
  customerId: 10,
  status: "ACTIVE",
  verifiedPhone: "+573001234567",
  phoneVerifiedAt: enrolledAt,
  enrolledAt,
  enrollmentSource: null,
  enrollmentSourceConsentVersion: null,
  enrollmentSourceConsentAt: null,
  lastQualifyingVisitAt: null,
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
  updatedAt: enrolledAt,
};

type TestDatabase = ReturnType<typeof createLoyaltyTestDatabase>;

type VisitOptions = {
  saleId?: number;
  subtotal?: number;
  regularDiscount?: number;
  loyaltyDiscount?: number;
  visitAt?: Date;
  program?: LoyaltyProgramConfig;
  transactionOptions?: LoyaltyTestTransactionOptions;
};

function visitDate(day: number): Date {
  return new Date(Date.UTC(2026, 10, day, 15));
}

function createDatabase() {
  return createLoyaltyTestDatabase(member);
}

function availableStampCount(db: TestDatabase) {
  return db.snapshot().stamps.filter((stamp) => stamp.status === "AVAILABLE")
    .length;
}

function consumedStampCount(db: TestDatabase) {
  return db.snapshot().stamps.filter((stamp) => stamp.status === "CONSUMED")
    .length;
}

function milestoneCount(db: TestDatabase) {
  return db
    .snapshot()
    .rewards.filter((reward) => reward.type === "VISIT_MILESTONE").length;
}

async function processVisit(
  db: TestDatabase,
  day: number,
  options: VisitOptions = {},
) {
  const now = options.visitAt ?? visitDate(day);
  const subtotal = options.subtotal ?? 100000;

  const regularDiscount = options.regularDiscount ?? 0;

  const loyaltyDiscount = options.loyaltyDiscount ?? 0;

  const currentProgram = options.program ?? program;

  const currentMember = db.snapshot().member;

  return db.transaction(
    now,
    async (tx) => {
      const accumulation = await accumulateLoyaltyStamp(tx, {
        program: currentProgram,
        member: currentMember,
        customerId: currentMember.customerId,
        saleId: options.saleId ?? 100 + day,
        visitAt: now,
        now,
        saleCompleted: true,
        purchase: {
          customerId: currentMember.customerId,
          eligibleSubtotal: subtotal,
          excludedSubtotal: 0,
          allocatedRegularDiscount: regularDiscount,
          allocatedLoyaltyDiscount: loyaltyDiscount,
          finalEligibleAmount: subtotal - regularDiscount - loyaltyDiscount,
        },
        usedLoyaltyReward: loyaltyDiscount > 0,
        actorUserId: 1,
      });

      const issuance =
        accumulation.status === "AWARDED"
          ? await issueAvailableLoyaltyMilestones(tx, {
              program: currentProgram,
              member: accumulation.member,
              now,
              actorUserId: 1,
            })
          : null;

      return {
        accumulation,
        issuance,
      };
    },
    options.transactionOptions,
  );
}

async function processVisits(db: TestDatabase, count: number) {
  for (let day = 1; day <= count; day++) {
    await processVisit(db, day);
  }
}

async function issueWelcome(db: TestDatabase, isNewCustomer = true) {
  const now = visitDate(1);

  return db.transaction(now, async (tx) =>
    issueLoyaltyWelcomeReward(tx, {
      program,
      member: db.snapshot().member,
      isNewCustomer,
      now,
      actorUserId: 1,
    }),
  );
}

// Stamp accumulation and milestone issuance.

test("first qualifying visit awards one stamp", async () => {
  const db = createDatabase();

  const result = await processVisit(db, 1);

  assert.equal(result.accumulation.status, "AWARDED");
  assert.equal(availableStampCount(db), 1);
  assert.equal(milestoneCount(db), 0);
  assert.equal(db.snapshot().visits.length, 1);
});

test("four qualifying visits preserve four available stamps", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  assert.equal(availableStampCount(db), 4);
  assert.equal(consumedStampCount(db), 0);
  assert.equal(milestoneCount(db), 0);
});

test("fifth qualifying visit automatically unlocks a reward", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  const result = await processVisit(db, 5);

  assert.equal(result.accumulation.status, "AWARDED");
  assert.equal(result.issuance?.status, "ISSUED");
  assert.equal(result.issuance?.issuedRewardCount, 1);

  assert.equal(availableStampCount(db), 0);
  assert.equal(consumedStampCount(db), 5);
  assert.equal(milestoneCount(db), 1);
});

test("all five consumed stamps reference the same reward", async () => {
  const db = createDatabase();

  await processVisits(db, 5);

  const state = db.snapshot();
  const reward = state.rewards[0];

  assert.ok(
    state.stamps.every(
      (stamp) => stamp.status === "CONSUMED" && stamp.rewardId === reward.id,
    ),
  );
});

test("milestone rewards preserve full technician commissions", async () => {
  const db = createDatabase();

  await processVisits(db, 5);

  const reward = db.snapshot().rewards[0];

  assert.equal(reward.type, "VISIT_MILESTONE");
  assert.equal(reward.discountPercent, 20);
  assert.equal(reward.maximumDiscount, 40000);
  assert.equal(reward.minimumPurchase, 60000);
  assert.equal(reward.protectTechnicianCommissions, true);
});

test("sixth qualifying visit starts another stamp cycle", async () => {
  const db = createDatabase();

  await processVisits(db, 6);

  assert.equal(availableStampCount(db), 1);
  assert.equal(consumedStampCount(db), 5);
  assert.equal(milestoneCount(db), 1);
});

test("ten qualifying visits unlock two milestone rewards", async () => {
  const db = createDatabase();

  await processVisits(db, 10);

  assert.equal(availableStampCount(db), 0);
  assert.equal(consumedStampCount(db), 10);
  assert.equal(milestoneCount(db), 2);
});

test("twelve qualifying visits preserve two remaining stamps", async () => {
  const db = createDatabase();

  await processVisits(db, 12);

  assert.equal(availableStampCount(db), 2);
  assert.equal(consumedStampCount(db), 10);
  assert.equal(milestoneCount(db), 2);
});

test("multiple rewards never reuse consumed stamps", async () => {
  const db = createDatabase();

  await processVisits(db, 10);

  const state = db.snapshot();

  for (const reward of state.rewards) {
    const linkedStamps = state.stamps.filter(
      (stamp) => stamp.rewardId === reward.id,
    );

    assert.equal(linkedStamps.length, 5);
  }

  assert.equal(new Set(state.stamps.map((stamp) => stamp.id)).size, 10);
});

// Duplicate and daily qualification protections.

test("retrying the fifth visit does not duplicate its reward", async () => {
  const db = createDatabase();

  await processVisits(db, 5);

  const before = db.snapshot();

  const result = await processVisit(db, 5);

  assert.equal(result.accumulation.status, "DUPLICATE");
  assert.equal(result.issuance, null);

  assert.deepEqual(db.snapshot(), before);
});

test("same-day purchases record activity without duplicate stamps", async () => {
  const db = createDatabase();

  await processVisit(db, 1);

  const result = await processVisit(db, 1, {
    saleId: 999,
    visitAt: new Date("2026-11-01T19:00:00.000Z"),
  });

  assert.equal(result.accumulation.status, "SKIPPED");
  assert.equal(result.accumulation.reason, "DAILY_STAMP_LIMIT_REACHED");

  assert.equal(availableStampCount(db), 1);
  assert.equal(db.snapshot().visits.length, 2);
  assert.equal(milestoneCount(db), 0);
});

test("purchases below the minimum do not earn stamps", async () => {
  const db = createDatabase();

  await processVisit(db, 1, {
    subtotal: 59999,
  });

  assert.equal(availableStampCount(db), 0);
  assert.equal(db.snapshot().visits.length, 0);
  assert.equal(milestoneCount(db), 0);
});

test("purchases at the exact minimum earn a stamp", async () => {
  const db = createDatabase();

  await processVisit(db, 1, {
    subtotal: 60000,
  });

  assert.equal(availableStampCount(db), 1);
});

test("discounted purchases use actual eligible customer payments", async () => {
  const db = createDatabase();

  await processVisit(db, 1, {
    subtotal: 100000,
    loyaltyDiscount: 20000,
  });

  const state = db.snapshot();

  assert.equal(state.stamps[0].qualifyingAmount, 80000);
  assert.equal(state.visits[0].qualifyingAmount, 80000);
});

test("discounted purchases below the net minimum do not qualify", async () => {
  const db = createDatabase();

  await processVisit(db, 1, {
    subtotal: 60000,
    loyaltyDiscount: 6000,
  });

  assert.equal(availableStampCount(db), 0);
  assert.equal(db.snapshot().visits.length, 0);
});

// Welcome reward coexistence.

test("welcome issuance does not consume stamps", async () => {
  const db = createDatabase();

  const result = await issueWelcome(db);

  assert.equal(result.status, "ISSUED");
  assert.equal(db.snapshot().rewards.length, 1);
  assert.equal(db.snapshot().stamps.length, 0);
});

test("welcome rewards preserve the shared discount policy", async () => {
  const db = createDatabase();

  await issueWelcome(db);

  const reward = db.snapshot().rewards[0];

  assert.equal(reward.type, "WELCOME");
  assert.equal(reward.discountPercent, 10);
  assert.equal(reward.maximumDiscount, 20000);
  assert.equal(reward.minimumPurchase, 60000);
  assert.equal(reward.protectTechnicianCommissions, false);
});

test("welcome rewards cannot be issued twice", async () => {
  const db = createDatabase();

  await issueWelcome(db);

  const before = db.snapshot();

  const result = await issueWelcome(db);

  assert.equal(result.status, "ALREADY_ISSUED");
  assert.deepEqual(db.snapshot(), before);
});

test("existing customers do not receive welcome rewards", async () => {
  const db = createDatabase();

  const result = await issueWelcome(db, false);

  assert.equal(result.status, "SKIPPED");
  assert.equal(db.snapshot().rewards.length, 0);
});

test("welcome and milestone rewards can coexist", async () => {
  const db = createDatabase();

  await issueWelcome(db);
  await processVisits(db, 5);

  const state = db.snapshot();

  const welcome = state.rewards.find((reward) => reward.type === "WELCOME");

  const milestone = state.rewards.find(
    (reward) => reward.type === "VISIT_MILESTONE",
  );

  assert.equal(state.rewards.length, 2);

  assert.equal(welcome?.protectTechnicianCommissions, false);

  assert.equal(milestone?.protectTechnicianCommissions, true);

  assert.equal(consumedStampCount(db), 5);
});

// Program controls.

test("DRAFT mode prevents transactional stamp accumulation", async () => {
  const db = createDatabase();

  await processVisit(db, 1, {
    program: {
      ...program,
      status: "DRAFT",
    },
  });

  assert.equal(db.snapshot().stamps.length, 0);
  assert.equal(db.snapshot().visits.length, 0);
  assert.equal(db.snapshot().rewards.length, 0);
});

test("PAUSED mode prevents the fifth stamp and reward issuance", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  await processVisit(db, 5, {
    program: {
      ...program,
      status: "PAUSED",
      pausedAt: visitDate(5),
    },
  });

  assert.equal(availableStampCount(db), 4);
  assert.equal(milestoneCount(db), 0);
});

// Audit reconciliation.

test("five qualifying visits create a complete audit history", async () => {
  const db = createDatabase();

  await processVisits(db, 5);

  const audits = db.snapshot().audits;

  assert.equal(
    audits.filter((audit) => audit.action === "STAMP_EARNED").length,
    5,
  );

  assert.equal(
    audits.filter((audit) => audit.action === "VISIT_QUALIFIED").length,
    5,
  );

  assert.equal(
    audits.filter((audit) => audit.action === "STAMP_CONSUMED").length,
    5,
  );

  assert.equal(
    audits.filter((audit) => audit.action === "REWARD_ISSUED").length,
    1,
  );

  assert.equal(audits.length, 16);
});

test("reward issuance follows stamp creation and consumption", async () => {
  const db = createDatabase();

  await processVisits(db, 5);

  const actions = db.snapshot().audits.map((audit) => audit.action);

  assert.ok(
    actions.lastIndexOf("STAMP_EARNED") < actions.indexOf("STAMP_CONSUMED"),
  );

  assert.ok(
    actions.lastIndexOf("STAMP_CONSUMED") < actions.indexOf("REWARD_ISSUED"),
  );
});

test("audit idempotency keys remain unique across reward cycles", async () => {
  const db = createDatabase();

  await issueWelcome(db);
  await processVisits(db, 10);

  const audits = db.snapshot().audits;

  const keys = audits.map((audit) => audit.idempotencyKey);

  assert.equal(new Set(keys).size, keys.length);
});
// Transaction rollback and failure recovery.

test("rolls back qualifying activity when stamp creation fails", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      processVisit(db, 1, {
        transactionOptions: {
          failStampWrite: true,
        },
      }),
    /Simulated stamp write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back stamp creation when qualifying visit creation fails", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      processVisit(db, 1, {
        transactionOptions: {
          failVisitWrite: true,
        },
      }),
    /Simulated visit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back qualifying activity when stamp auditing fails", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      processVisit(db, 1, {
        transactionOptions: {
          failAuditAction: "STAMP_EARNED",
        },
      }),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back qualifying activity when visit auditing fails", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      processVisit(db, 1, {
        transactionOptions: {
          failAuditAction: "VISIT_QUALIFIED",
        },
      }),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back the fifth visit when milestone creation fails", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      processVisit(db, 5, {
        transactionOptions: {
          failRewardWrite: true,
        },
      }),
    /Simulated reward write failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(availableStampCount(db), 4);
  assert.equal(consumedStampCount(db), 0);
  assert.equal(milestoneCount(db), 0);
  assert.equal(db.snapshot().visits.length, 4);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back milestone creation when stamp consumption fails", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  const before = db.snapshot();
  const callOffset = db.calls.length;

  await assert.rejects(() =>
    processVisit(db, 5, {
      transactionOptions: {
        failConsumption: true,
      },
    }),
  );

  const attemptedCalls = db.calls.slice(callOffset);

  assert.ok(attemptedCalls.includes("CREATE_REWARD"));
  assert.ok(attemptedCalls.includes("CONSUME_STAMPS"));

  assert.deepEqual(db.snapshot(), before);

  assert.equal(availableStampCount(db), 4);
  assert.equal(milestoneCount(db), 0);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back reward issuance when stamp consumption auditing fails", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      processVisit(db, 5, {
        transactionOptions: {
          failAuditAction: "STAMP_CONSUMED",
        },
      }),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(availableStampCount(db), 4);
  assert.equal(consumedStampCount(db), 0);
  assert.equal(milestoneCount(db), 0);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back all fifth visit changes when reward auditing fails", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      processVisit(db, 5, {
        transactionOptions: {
          failAuditAction: "REWARD_ISSUED",
        },
      }),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.snapshot().audits.length, 8);
  assert.equal(db.snapshot().visits.length, 4);
  assert.equal(availableStampCount(db), 4);
  assert.equal(milestoneCount(db), 0);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("successfully retries a fifth visit after a failed transaction", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  await assert.rejects(
    () =>
      processVisit(db, 5, {
        transactionOptions: {
          failRewardWrite: true,
        },
      }),
    /Simulated reward write failure/,
  );

  const result = await processVisit(db, 5);

  assert.equal(result.accumulation.status, "AWARDED");
  assert.equal(result.issuance?.status, "ISSUED");

  assert.equal(availableStampCount(db), 0);
  assert.equal(consumedStampCount(db), 5);
  assert.equal(milestoneCount(db), 1);

  assert.equal(db.snapshot().visits.length, 5);
  assert.equal(db.snapshot().audits.length, 16);

  assert.equal(db.calls.at(-1), "COMMIT");
});

test("retrying a recovered transaction does not duplicate loyalty records", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  await assert.rejects(
    () =>
      processVisit(db, 5, {
        transactionOptions: {
          failAuditAction: "REWARD_ISSUED",
        },
      }),
    /Simulated audit write failure/,
  );

  await processVisit(db, 5);

  const before = db.snapshot();

  const retry = await processVisit(db, 5);

  assert.equal(retry.accumulation.status, "DUPLICATE");
  assert.equal(retry.issuance, null);

  assert.deepEqual(db.snapshot(), before);

  assert.equal(milestoneCount(db), 1);
  assert.equal(consumedStampCount(db), 5);
});

test("rolls back welcome reward creation when auditing fails", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  const now = visitDate(1);

  await assert.rejects(
    () =>
      db.transaction(
        now,
        (tx) =>
          issueLoyaltyWelcomeReward(tx, {
            program,
            member: db.snapshot().member,
            isNewCustomer: true,
            now,
            actorUserId: 1,
          }),
        {
          failAuditAction: "REWARD_ISSUED",
        },
      ),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.snapshot().rewards.length, 0);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("welcome issuance can recover after a failed transaction", async () => {
  const db = createDatabase();

  const now = visitDate(1);

  await assert.rejects(
    () =>
      db.transaction(
        now,
        (tx) =>
          issueLoyaltyWelcomeReward(tx, {
            program,
            member: db.snapshot().member,
            isNewCustomer: true,
            now,
            actorUserId: 1,
          }),
        {
          failRewardWrite: true,
        },
      ),
    /Simulated reward write failure/,
  );

  const result = await issueWelcome(db);

  assert.equal(result.status, "ISSUED");

  const state = db.snapshot();

  assert.equal(state.rewards.length, 1);
  assert.equal(state.audits.length, 1);

  assert.equal(state.rewards[0].type, "WELCOME");

  assert.equal(state.rewards[0].protectTechnicianCommissions, false);

  assert.equal(db.calls.at(-1), "COMMIT");
});

// Pending administrative review restrictions
// during qualifying stamp accumulation.

function createLifecycleReview(
  changes: Partial<LoyaltyReviewCaseInput> = {},
  recordChanges: Partial<LoyaltyReviewCase> = {},
): LoyaltyReviewCase {
  const now = visitDate(1);

  const prepared = prepareLoyaltyReviewCase({
    memberId: member.id,
    saleId: 900,

    rewardId: null,
    stampId: null,
    redemptionId: null,

    type: "INCONSISTENT_ACTIVITY",

    reason: "Membership activity requires review",

    correctedEligibleAmount: 50000,
    fullyRefunded: false,

    programVersion: 1,
    actorUserId: 8,

    now,

    ...changes,
  });

  return {
    ...prepared,

    id: 1,

    resolvedAt: null,
    resolvedByUserId: null,
    resolutionNote: null,

    createdAt: now,
    updatedAt: now,

    ...recordChanges,
  };
}

function createRestrictedLifecycleDatabase(reviewCases: LoyaltyReviewCase[]) {
  return createLoyaltyTestDatabase(member, {
    reviewCases,
  });
}

function assertRestrictedAccumulation(
  result: Awaited<ReturnType<typeof processVisit>>,
) {
  assert.equal(result.accumulation.status, "SKIPPED");

  assert.equal(result.accumulation.reason, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.accumulation.stamp, null);

  assert.equal(result.accumulation.qualifyingVisit, null);

  assert.equal(result.accumulation.activityUpdated, false);

  assert.deepEqual(result.accumulation.expiredStampIds, []);

  assert.equal(result.issuance, null);
}

// Normal accumulation.

test("pending review enforcement preserves normal qualifying purchases", async () => {
  const db = createRestrictedLifecycleDatabase([]);

  const result = await processVisit(db, 2);

  assert.equal(result.accumulation.status, "AWARDED");

  assert.equal(availableStampCount(db), 1);
  assert.equal(db.snapshot().visits.length, 1);

  assert.deepEqual(db.snapshot().member.lastQualifyingVisitAt, visitDate(2));
});

// Membership-wide restrictions.

test("inconsistent membership activity blocks new qualifying stamps", async () => {
  const db = createRestrictedLifecycleDatabase([createLifecycleReview()]);

  const before = db.snapshot();

  const result = await processVisit(db, 2);

  assertRestrictedAccumulation(result);

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.calls.at(-1), "COMMIT");
});

test("inconsistent activity blocks stamps even when a specific reward is identified", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      rewardId: 100,
    }),
  ]);

  const before = db.snapshot();

  const result = await processVisit(db, 2);

  assertRestrictedAccumulation(result);

  assert.deepEqual(db.snapshot(), before);
});

test("restricted accumulation does not create loyalty audit records", async () => {
  const db = createRestrictedLifecycleDatabase([createLifecycleReview()]);

  await processVisit(db, 2);

  assert.equal(db.snapshot().audits.length, 0);

  assert.ok(!db.calls.includes("AUDIT:STAMP_EARNED"));

  assert.ok(!db.calls.includes("AUDIT:VISIT_QUALIFIED"));
});

// Sale-specific restrictions.

test("blocks qualifying activity for a sale under review", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "PARTIAL_REFUND",

      saleId: 102,

      rewardId: 100,
      redemptionId: 20,
    }),
  ]);

  const before = db.snapshot();

  const result = await processVisit(db, 2);

  assertRestrictedAccumulation(result);

  assert.deepEqual(db.snapshot(), before);
});

test("blocks stamp accumulation when current sale attribution is unknown", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

      memberId: null,
      saleId: 102,
    }),
  ]);

  const before = db.snapshot();

  const result = await processVisit(db, 2);

  assertRestrictedAccumulation(result);

  assert.deepEqual(db.snapshot(), before);
});

test("another member's review blocks accumulation for a shared disputed sale", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      memberId: 2,
      saleId: 102,

      type: "PARTIAL_REFUND",

      rewardId: 200,
      redemptionId: 30,
    }),
  ]);

  const before = db.snapshot();

  const result = await processVisit(db, 2);

  assertRestrictedAccumulation(result);

  assert.deepEqual(db.snapshot(), before);
});

test("another member's unrelated review does not block qualifying activity", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      memberId: 2,
      saleId: 900,
    }),
  ]);

  const result = await processVisit(db, 2);

  assert.equal(result.accumulation.status, "AWARDED");

  assert.equal(availableStampCount(db), 1);
});

// Targeted restrictions preserve unrelated activity.

test("partial refund review on another sale permits new qualifying stamps", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "PARTIAL_REFUND",

      rewardId: 100,
      redemptionId: 20,
    }),
  ]);

  const result = await processVisit(db, 2);

  assert.equal(result.accumulation.status, "AWARDED");

  assert.equal(availableStampCount(db), 1);
  assert.equal(db.snapshot().visits.length, 1);

  assert.equal(db.snapshot().reviewCases[0].status, "PENDING");
});

test("welcome refund verification permits unrelated stamp accumulation", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "WELCOME_REFUND_VERIFICATION",

      rewardId: 100,
      redemptionId: 20,

      correctedEligibleAmount: 0,
      fullyRefunded: true,
    }),
  ]);

  const result = await processVisit(db, 2);

  assert.equal(result.accumulation.status, "AWARDED");

  assert.equal(availableStampCount(db), 1);
});

test("blocked reward restoration permits unrelated qualifying purchases", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "REWARD_RESTORATION_BLOCKED",

      rewardId: 100,
      redemptionId: 20,

      correctedEligibleAmount: 0,
      fullyRefunded: true,
    }),
  ]);

  const result = await processVisit(db, 2);

  assert.equal(result.accumulation.status, "AWARDED");

  assert.equal(availableStampCount(db), 1);
});

test("manual stamp review permits new unrelated stamp accumulation", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "MANUAL_STAMP_REVIEW",

      stampId: 5,
    }),
  ]);

  const result = await processVisit(db, 2);

  assert.equal(result.accumulation.status, "AWARDED");

  assert.equal(availableStampCount(db), 1);
});

test("invalidated redeemed reward review permits unrelated qualifying activity", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "REDEEMED_REWARD_INVALIDATED",

      rewardId: 100,
      stampId: 5,
      redemptionId: 20,
    }),
  ]);

  const result = await processVisit(db, 2);

  assert.equal(result.accumulation.status, "AWARDED");

  assert.equal(availableStampCount(db), 1);
});

// Existing transaction duplicate protection.

test("previously credited visits remain duplicates during administrative review", async () => {
  const original = createDatabase();

  await processVisit(original, 2);

  const state = original.snapshot();

  const db = createLoyaltyTestDatabase(state.member, {
    ...state,

    reviewCases: [createLifecycleReview()],
  });

  const before = db.snapshot();

  const result = await processVisit(db, 2);

  assert.equal(result.accumulation.status, "DUPLICATE");

  assert.equal(result.accumulation.reason, "SALE_ALREADY_PROCESSED");

  assert.equal(result.accumulation.activityUpdated, false);

  assert.deepEqual(db.snapshot(), before);

  assert.ok(!db.calls.includes("FIND_REVIEW_RESTRICTIONS"));
});

test("duplicate qualifying visits do not require another review lookup", async () => {
  const db = createDatabase();

  await processVisit(db, 2);

  const before = db.snapshot();

  const result = await processVisit(db, 2, {
    transactionOptions: {
      failReviewRestrictionRead: true,
    },
  });

  assert.equal(result.accumulation.status, "DUPLICATE");

  assert.deepEqual(db.snapshot(), before);
});

// Same-day purchase restrictions.

test("restricted same-day purchases cannot extend qualifying membership activity", async () => {
  const original = createDatabase();

  await processVisit(original, 2);

  const state = original.snapshot();

  const db = createLoyaltyTestDatabase(state.member, {
    ...state,

    reviewCases: [
      createLifecycleReview({
        saleId: 202,

        type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
        memberId: null,
      }),
    ],
  });

  const before = db.snapshot();

  const result = await processVisit(db, 2, {
    saleId: 202,

    visitAt: new Date("2026-11-02T18:00:00.000Z"),
  });

  assertRestrictedAccumulation(result);

  assert.deepEqual(db.snapshot(), before);

  assert.equal(availableStampCount(db), 1);
  assert.equal(db.snapshot().visits.length, 1);

  assert.deepEqual(db.snapshot().member.lastQualifyingVisitAt, visitDate(2));
});

// Inactivity protection.

test("restricted purchases do not expire or extend existing stamp balances", async () => {
  const original = createDatabase();

  await processVisit(original, 2);

  const state = original.snapshot();

  const db = createLoyaltyTestDatabase(state.member, {
    ...state,

    reviewCases: [createLifecycleReview()],
  });

  const before = db.snapshot();

  const result = await processVisit(db, 3, {
    saleId: 9000,

    visitAt: new Date("2027-11-03T15:00:00.000Z"),
  });

  assertRestrictedAccumulation(result);

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.snapshot().stamps[0].status, "AVAILABLE");
});

// Fifth visit protection.

test("restricted fifth visit cannot unlock a milestone reward", async () => {
  const original = createDatabase();

  await processVisits(original, 4);

  const state = original.snapshot();

  const db = createLoyaltyTestDatabase(state.member, {
    ...state,

    reviewCases: [createLifecycleReview()],
  });

  const before = db.snapshot();

  const result = await processVisit(db, 5);

  assertRestrictedAccumulation(result);

  assert.deepEqual(db.snapshot(), before);

  assert.equal(availableStampCount(db), 4);
  assert.equal(consumedStampCount(db), 0);
  assert.equal(milestoneCount(db), 0);
});

// Nonqualifying purchases avoid unnecessary lookups.

test("purchases below the qualifying minimum do not require restriction lookups", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  const result = await processVisit(db, 2, {
    subtotal: 50000,

    transactionOptions: {
      failReviewRestrictionRead: true,
    },
  });

  assert.equal(result.accumulation.status, "SKIPPED");

  assert.equal(result.accumulation.reason, "MINIMUM_PURCHASE_NOT_MET");

  assert.deepEqual(db.snapshot(), before);
});

// Transaction rollback and retry.

test("restriction lookup failures roll back qualifying activity", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      processVisit(db, 2, {
        transactionOptions: {
          failReviewRestrictionRead: true,
        },
      }),
    /Simulated review restriction lookup failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("restriction lookup failure preserves four previously earned stamps", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      processVisit(db, 5, {
        transactionOptions: {
          failReviewRestrictionRead: true,
        },
      }),
    /Simulated review restriction lookup failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(availableStampCount(db), 4);
  assert.equal(milestoneCount(db), 0);
});

test("qualifying purchases can retry successfully after restriction lookup failure", async () => {
  const db = createDatabase();

  await assert.rejects(() =>
    processVisit(db, 2, {
      transactionOptions: {
        failReviewRestrictionRead: true,
      },
    }),
  );

  const result = await processVisit(db, 2);

  assert.equal(result.accumulation.status, "AWARDED");

  assert.equal(availableStampCount(db), 1);
  assert.equal(db.snapshot().visits.length, 1);
  assert.equal(db.snapshot().audits.length, 2);
});

test("fifth visit retry unlocks exactly one milestone after restriction lookup failure", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  await assert.rejects(() =>
    processVisit(db, 5, {
      transactionOptions: {
        failReviewRestrictionRead: true,
      },
    }),
  );

  const result = await processVisit(db, 5);

  assert.equal(result.accumulation.status, "AWARDED");

  assert.equal(result.issuance?.status, "ISSUED");

  assert.equal(availableStampCount(db), 0);
  assert.equal(consumedStampCount(db), 5);
  assert.equal(milestoneCount(db), 1);
  assert.equal(db.snapshot().visits.length, 5);
});

// Pending administrative review restrictions
// during milestone and welcome reward issuance.

function issueRestrictedMilestones(
  db: TestDatabase,
  options: LoyaltyTestTransactionOptions = {},
) {
  const now = visitDate(6);

  return db.transaction(
    now,
    (tx) =>
      issueAvailableLoyaltyMilestones(tx, {
        program,
        member: db.snapshot().member,
        now,
        actorUserId: 8,
      }),
    options,
  );
}

function assertRestrictedMilestoneIssuance(
  result: Awaited<ReturnType<typeof issueRestrictedMilestones>>,
) {
  assert.equal(result.status, "SKIPPED");

  assert.equal(result.reason, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.issuedRewardCount, 0);
  assert.equal(result.consumedStampCount, 0);

  assert.deepEqual(result.rewards, []);
  assert.deepEqual(result.expiredStampIds, []);
}

// Membership-wide milestone restrictions.

test("inconsistent activity prevents independent milestone issuance", async () => {
  const db = createRestrictedLifecycleDatabase([createLifecycleReview()]);

  const before = db.snapshot();

  const result = await issueRestrictedMilestones(db);

  assertRestrictedMilestoneIssuance(result);

  assert.deepEqual(db.snapshot(), before);
});

test("manual stamp review prevents independent milestone issuance", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "MANUAL_STAMP_REVIEW",
      stampId: 1,
    }),
  ]);

  const before = db.snapshot();

  const result = await issueRestrictedMilestones(db);

  assertRestrictedMilestoneIssuance(result);

  assert.deepEqual(db.snapshot(), before);
});

test("manual stamp review preserves five accumulated stamps without issuing a reward", async () => {
  const original = createDatabase();

  await processVisits(original, 4);

  const state = original.snapshot();

  const db = createLoyaltyTestDatabase(state.member, {
    ...state,

    reviewCases: [
      createLifecycleReview({
        type: "MANUAL_STAMP_REVIEW",
        stampId: state.stamps[0].id,
      }),
    ],
  });

  const result = await processVisit(db, 5);

  assert.equal(result.accumulation.status, "AWARDED");

  assert.equal(result.issuance?.status, "SKIPPED");

  assert.equal(result.issuance?.reason, "REQUIRES_OWNER_REVIEW");

  assert.equal(availableStampCount(db), 5);
  assert.equal(consumedStampCount(db), 0);
  assert.equal(milestoneCount(db), 0);

  assert.equal(db.snapshot().visits.length, 5);
});

test("repeated restricted milestone issuance preserves accumulated stamps", async () => {
  const original = createDatabase();

  await processVisits(original, 4);

  const state = original.snapshot();

  const db = createLoyaltyTestDatabase(state.member, {
    ...state,

    reviewCases: [
      createLifecycleReview({
        type: "MANUAL_STAMP_REVIEW",
        stampId: state.stamps[0].id,
      }),
    ],
  });

  await processVisit(db, 5);

  const before = db.snapshot();

  const first = await issueRestrictedMilestones(db);

  const second = await issueRestrictedMilestones(db);

  assertRestrictedMilestoneIssuance(first);
  assertRestrictedMilestoneIssuance(second);

  assert.deepEqual(db.snapshot(), before);
});

// Individual restricted stamp protection.

test("individually disputed stamps cannot be consumed into a milestone reward", async () => {
  const original = createDatabase();

  await processVisits(original, 4);

  const state = original.snapshot();

  const db = createLoyaltyTestDatabase(state.member, {
    ...state,

    reviewCases: [
      createLifecycleReview({
        type: "PARTIAL_REFUND",

        rewardId: 100,
        redemptionId: 20,

        stampId: state.stamps[0].id,
      }),
    ],
  });

  const before = db.snapshot();

  await assert.rejects(
    () => processVisit(db, 5),
    /LOYALTY_MILESTONE_RESTRICTED_STAMP/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(availableStampCount(db), 4);
  assert.equal(consumedStampCount(db), 0);
  assert.equal(milestoneCount(db), 0);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

// Unrelated review cases preserve milestones.

test("welcome refund verification permits unrelated milestone issuance", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "WELCOME_REFUND_VERIFICATION",

      rewardId: 100,
      redemptionId: 20,

      fullyRefunded: true,
      correctedEligibleAmount: 0,
    }),
  ]);

  await processVisits(db, 5);

  assert.equal(milestoneCount(db), 1);
  assert.equal(consumedStampCount(db), 5);
  assert.equal(availableStampCount(db), 0);

  const reward = db.snapshot().rewards[0];

  assert.equal(reward.discountPercent, 20);

  assert.equal(reward.protectTechnicianCommissions, true);
});

test("ambiguous member attribution permits otherwise valid milestone issuance", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
    }),
  ]);

  await processVisits(db, 5);

  assert.equal(milestoneCount(db), 1);
  assert.equal(consumedStampCount(db), 5);
});

test("unrelated reward restoration review preserves milestone issuance", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "REWARD_RESTORATION_BLOCKED",

      rewardId: 100,
      redemptionId: 20,

      fullyRefunded: true,
      correctedEligibleAmount: 0,
    }),
  ]);

  await processVisits(db, 5);

  assert.equal(milestoneCount(db), 1);
  assert.equal(consumedStampCount(db), 5);
});

test("another member's review does not block milestone issuance", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      memberId: 2,
    }),
  ]);

  await processVisits(db, 5);

  assert.equal(milestoneCount(db), 1);
  assert.equal(consumedStampCount(db), 5);
});

// Welcome reward restrictions.

test("ambiguous customer attribution prevents new welcome reward issuance", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
    }),
  ]);

  const before = db.snapshot();

  const result = await issueWelcome(db);

  assert.equal(result.status, "SKIPPED");

  assert.equal(result.reason, "REQUIRES_OWNER_REVIEW");

  assert.equal(result.reward, null);

  assert.deepEqual(db.snapshot(), before);
});

test("welcome refund verification prevents additional welcome issuance", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "WELCOME_REFUND_VERIFICATION",

      rewardId: 100,
      redemptionId: 20,

      fullyRefunded: true,
      correctedEligibleAmount: 0,
    }),
  ]);

  const before = db.snapshot();

  const result = await issueWelcome(db);

  assert.equal(result.status, "SKIPPED");

  assert.equal(result.reason, "REQUIRES_OWNER_REVIEW");

  assert.deepEqual(db.snapshot(), before);
});

test("manual stamp review does not independently prevent welcome issuance", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "MANUAL_STAMP_REVIEW",
      stampId: 1,
    }),
  ]);

  const result = await issueWelcome(db);

  assert.equal(result.status, "ISSUED");

  assert.equal(result.reward?.type, "WELCOME");

  assert.equal(result.reward?.protectTechnicianCommissions, false);

  assert.equal(result.reward?.requiredStamps, 0);
});

test("another member's review does not prevent welcome issuance", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      memberId: 2,

      type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
    }),
  ]);

  const result = await issueWelcome(db);

  assert.equal(result.status, "ISSUED");
});

test("existing lifetime welcome rewards preserve duplicate protection during review", async () => {
  const original = createDatabase();

  await issueWelcome(original);

  const state = original.snapshot();

  const db = createLoyaltyTestDatabase(state.member, {
    ...state,

    reviewCases: [
      createLifecycleReview({
        type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
      }),
    ],
  });

  const before = db.snapshot();

  const result = await issueWelcome(db);

  assert.equal(result.status, "ALREADY_ISSUED");

  assert.equal(result.reason, "WELCOME_REWARD_ALREADY_ISSUED");

  assert.deepEqual(db.snapshot(), before);
});

test("existing customers remain ineligible for welcome rewards during review", async () => {
  const db = createRestrictedLifecycleDatabase([
    createLifecycleReview({
      type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
    }),
  ]);

  const before = db.snapshot();

  const result = await issueWelcome(db, false);

  assert.equal(result.status, "SKIPPED");

  assert.equal(result.reason, "WELCOME_REWARD_NOT_ELIGIBLE");

  assert.deepEqual(db.snapshot(), before);
});

// Restriction lookup failures.

test("milestone issuance fails safely when review lookup fails", async () => {
  const db = createDatabase();

  await processVisits(db, 4);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      issueRestrictedMilestones(db, {
        failReviewRestrictionRead: true,
      }),
    /Simulated review restriction lookup failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("welcome issuance fails safely when review lookup fails", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      db.transaction(
        visitDate(1),
        (tx) =>
          issueLoyaltyWelcomeReward(tx, {
            program,
            member: db.snapshot().member,
            isNewCustomer: true,
            now: visitDate(1),
            actorUserId: 8,
          }),
        {
          failReviewRestrictionRead: true,
        },
      ),
    /Simulated review restriction lookup failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("welcome issuance can retry after a restriction lookup failure", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      db.transaction(
        visitDate(1),
        (tx) =>
          issueLoyaltyWelcomeReward(tx, {
            program,
            member: db.snapshot().member,
            isNewCustomer: true,
            now: visitDate(1),
            actorUserId: 8,
          }),
        {
          failReviewRestrictionRead: true,
        },
      ),
    /Simulated review restriction lookup failure/,
  );

  const result = await issueWelcome(db);

  assert.equal(result.status, "ISSUED");

  assert.equal(db.snapshot().rewards.length, 1);
  assert.equal(db.snapshot().audits.length, 1);

  assert.equal(db.snapshot().rewards[0].protectTechnicianCommissions, false);
});
