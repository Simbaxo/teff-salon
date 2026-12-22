import assert from "node:assert/strict";

import { reverseLoyaltyQualifyingVisit } from "../src/lib/loyalty/qualifying-visit-reversal";

import { reverseLoyaltyStamp } from "../src/lib/loyalty/stamp-reversal";
import { test } from "node:test";

import type {
  LoyaltyMember,
  LoyaltyStamp,
  LoyaltyQualifyingVisit,
} from "../src/generated/prisma/client";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import type { LoyaltyProgramConfig } from "../src/lib/loyalty/types";

import {
  getLoyaltyLocalDate,
  calculateStampExpiration,
} from "../src/lib/loyalty/dates";

import { reconcileLoyaltyMemberActivity } from "../src/lib/loyalty/member-activity-reconciliation";

import {
  createLoyaltyTestDatabase,
  type LoyaltyTestTransactionOptions,
} from "./helpers/loyalty-transaction";

const enrolledAt = new Date("2025-10-01T15:00:00.000Z");

const olderVisitAt = new Date("2025-11-10T15:00:00.000Z");

const latestVisitAt = new Date("2026-10-20T15:00:00.000Z");

const now = new Date("2026-11-25T15:00:00.000Z");

const correctedExpirationAt = new Date("2026-11-10T15:00:00.000Z");

const program: LoyaltyProgramConfig = {
  id: LOYALTY_PROGRAM_ID,

  ...LOYALTY_DEFAULTS,

  status: "ACTIVE",

  launchedAt: enrolledAt,
  pausedAt: null,

  createdAt: enrolledAt,
  updatedAt: now,
};

function createMember(changes: Partial<LoyaltyMember> = {}): LoyaltyMember {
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
    lastQualifyingVisitAt: latestVisitAt,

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
    updatedAt: latestVisitAt,

    ...changes,
  };
}

function createVisit(
  changes: Partial<LoyaltyQualifyingVisit> = {},
): LoyaltyQualifyingVisit {
  const visit: LoyaltyQualifyingVisit = {
    id: 1,
    memberId: 1,
    saleId: 100,

    status: "QUALIFIED",
    source: "CHECKOUT",

    visitDate: getLoyaltyLocalDate(olderVisitAt),

    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,

    programVersion: 1,

    visitedAt: olderVisitAt,
    qualifiedAt: olderVisitAt,

    stampAwarded: true,

    reversedAt: null,
    reversalReason: null,

    idempotencyKey: "loyalty-visit:1:100",

    createdAt: olderVisitAt,
    updatedAt: olderVisitAt,

    ...changes,
  };

  if (changes.visitDate === undefined) {
    visit.visitDate = getLoyaltyLocalDate(visit.visitedAt);
  }

  if (changes.idempotencyKey === undefined) {
    visit.idempotencyKey = `loyalty-visit:${visit.memberId}:${visit.saleId}`;
  }

  return visit;
}

function createReversedVisit(
  changes: Partial<LoyaltyQualifyingVisit> = {},
): LoyaltyQualifyingVisit {
  return createVisit({
    id: 2,
    saleId: 101,

    status: "REVERSED",

    visitedAt: latestVisitAt,
    qualifiedAt: latestVisitAt,

    reversedAt: now,
    reversalReason: "Full refund",

    createdAt: latestVisitAt,
    updatedAt: now,

    ...changes,
  });
}

function createStamp(changes: Partial<LoyaltyStamp> = {}): LoyaltyStamp {
  const stamp: LoyaltyStamp = {
    id: 1,
    memberId: 1,
    saleId: 100,

    rewardId: null,

    status: "AVAILABLE",
    source: "CHECKOUT",

    visitDate: getLoyaltyLocalDate(olderVisitAt),

    qualifyingAmount: 100000,
    minimumQualifyingPurchase: 60000,

    programVersion: 1,

    earnedAt: olderVisitAt,
    issuedAt: olderVisitAt,

    consumedAt: null,
    expiredAt: null,
    reversedAt: null,

    reason: null,

    idempotencyKey: "loyalty-stamp:1:100",

    createdAt: olderVisitAt,
    updatedAt: olderVisitAt,

    ...changes,
  };

  if (changes.visitDate === undefined) {
    stamp.visitDate = getLoyaltyLocalDate(stamp.earnedAt);
  }

  if (changes.idempotencyKey === undefined) {
    stamp.idempotencyKey = `loyalty-stamp:${stamp.memberId}:${stamp.saleId}`;
  }

  return stamp;
}

type DatabaseOptions = {
  member?: LoyaltyMember;
  visits?: LoyaltyQualifyingVisit[];
  stamps?: LoyaltyStamp[];
};

function createDatabase(options: DatabaseOptions = {}) {
  return createLoyaltyTestDatabase(options.member ?? createMember(), {
    visits: options.visits ?? [createVisit(), createReversedVisit()],

    stamps: options.stamps ?? [createStamp()],
  });
}

type TestDatabase = ReturnType<typeof createDatabase>;

type ReconciliationOptions = {
  now?: Date;

  program?: LoyaltyProgramConfig;

  memberId?: number;

  transactionOptions?: LoyaltyTestTransactionOptions;
};

function reconcile(db: TestDatabase, options: ReconciliationOptions = {}) {
  const transactionTime = options.now ?? now;

  return db.transaction(
    transactionTime,
    (tx) =>
      reconcileLoyaltyMemberActivity(tx, {
        program: options.program ?? program,
        memberId: options.memberId ?? 1,
        now: transactionTime,
      }),
    options.transactionOptions,
  );
}

// Corrected membership activity and expiration.

test("recalculates activity and expires stamps using the corrected deadline", async () => {
  const db = createDatabase();

  const result = await reconcile(db);

  assert.equal(result.status, "UPDATED");
  assert.equal(result.activityUpdated, true);

  assert.equal(result.expiredCount, 1);

  assert.deepEqual(result.expiredStampIds, [1]);

  assert.deepEqual(result.expiration.expirationAt, correctedExpirationAt);

  const state = db.snapshot();

  assert.deepEqual(state.member.lastQualifyingVisitAt, olderVisitAt);

  assert.equal(state.stamps[0].status, "EXPIRED");

  assert.equal(db.calls.at(-1), "COMMIT");
});

test("preserves stamps when the corrected deadline remains in the future", async () => {
  const remainingVisitAt = new Date("2026-01-10T15:00:00.000Z");

  const db = createDatabase({
    visits: [
      createVisit({
        visitedAt: remainingVisitAt,
        qualifiedAt: remainingVisitAt,
      }),

      createReversedVisit(),
    ],

    stamps: [
      createStamp({
        earnedAt: remainingVisitAt,
        issuedAt: remainingVisitAt,
      }),
    ],
  });

  const result = await reconcile(db);

  assert.equal(result.activityUpdated, true);
  assert.equal(result.expiredCount, 0);

  assert.equal(db.snapshot().stamps[0].status, "AVAILABLE");

  assert.deepEqual(
    result.expiration.expirationAt,
    new Date("2027-01-10T15:00:00.000Z"),
  );
});

test("expires available stamps at the exact corrected deadline", async () => {
  const db = createDatabase({
    visits: [
      createVisit(),

      createReversedVisit({
        reversedAt: correctedExpirationAt,
        updatedAt: correctedExpirationAt,
      }),
    ],
  });

  const result = await reconcile(db, {
    now: correctedExpirationAt,
  });

  assert.equal(result.expiredCount, 1);

  assert.equal(result.expiration.inactivityDeadlineReached, true);
});

test("preserves stamps immediately before the corrected deadline", async () => {
  const processingTime = new Date(correctedExpirationAt.getTime() - 1);

  const db = createDatabase({
    visits: [
      createVisit(),

      createReversedVisit({
        reversedAt: processingTime,
        updatedAt: processingTime,
      }),
    ],
  });

  const result = await reconcile(db, {
    now: processingTime,
  });

  assert.equal(result.expiredCount, 0);

  assert.equal(db.snapshot().stamps[0].status, "AVAILABLE");
});

test("records the actual corrected deadline rather than the processing time", async () => {
  const db = createDatabase();

  await reconcile(db);

  const stamp = db.snapshot().stamps[0];

  assert.deepEqual(stamp.expiredAt, correctedExpirationAt);

  assert.notEqual(stamp.expiredAt?.getTime(), now.getTime());

  assert.equal(stamp.reason, "INACTIVITY_EXPIRATION");
});

test("processes expiration even when membership activity is unchanged", async () => {
  const db = createDatabase({
    member: createMember({
      lastQualifyingVisitAt: olderVisitAt,
    }),
  });

  const result = await reconcile(db);

  assert.equal(result.status, "UPDATED");
  assert.equal(result.activityUpdated, false);
  assert.equal(result.expiredCount, 1);

  assert.ok(!db.calls.includes("UPDATE_ACTIVITY"));
});

test("returns unchanged when no activity correction or expiration is needed", async () => {
  const db = createDatabase({
    member: createMember(),

    visits: [
      createVisit({
        visitedAt: latestVisitAt,
        qualifiedAt: latestVisitAt,
      }),
    ],
  });

  const result = await reconcile(db);

  assert.equal(result.status, "UNCHANGED");
  assert.equal(result.activityUpdated, false);
  assert.equal(result.expiredCount, 0);
});

// Empty activity and same-day purchases.

test("clears membership activity when all qualifying visits are reversed", async () => {
  const db = createDatabase({
    visits: [createReversedVisit()],
    stamps: [],
  });

  const result = await reconcile(db);

  assert.equal(result.activityUpdated, true);
  assert.equal(result.expiredCount, 0);

  assert.equal(result.expiration.expirationAt, null);

  assert.equal(db.snapshot().member.lastQualifyingVisitAt, null);
});

test("rejects available stamps without remaining qualifying activity", async () => {
  const db = createDatabase({
    visits: [createReversedVisit()],
  });

  const before = db.snapshot();

  await assert.rejects(
    () => reconcile(db),
    /LOYALTY_MISSING_QUALIFYING_ACTIVITY/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("same-day qualifying purchases without stamps preserve inactivity protection", async () => {
  const sameDayVisitAt = new Date("2026-10-20T21:00:00.000Z");

  const db = createDatabase({
    member: createMember({
      lastQualifyingVisitAt: sameDayVisitAt,
    }),

    visits: [
      createVisit(),

      createReversedVisit(),

      createVisit({
        id: 3,
        saleId: 102,

        visitedAt: sameDayVisitAt,
        qualifiedAt: sameDayVisitAt,

        stampAwarded: false,
      }),
    ],
  });

  const result = await reconcile(db);

  assert.equal(result.activityUpdated, false);
  assert.equal(result.expiredCount, 0);

  assert.deepEqual(result.activity.lastQualifyingVisitAt, sameDayVisitAt);
});

// Program state and membership status.

test("DRAFT mode corrects activity without automatically expiring stamps", async () => {
  const db = createDatabase();

  const result = await reconcile(db, {
    program: {
      ...program,
      status: "DRAFT",
      launchedAt: null,
    },
  });

  assert.equal(result.activityUpdated, true);
  assert.equal(result.expiredCount, 0);

  assert.equal(db.snapshot().stamps[0].status, "AVAILABLE");

  assert.equal(db.snapshot().audits.length, 0);
});

test("PAUSED mode continues inactivity expiration", async () => {
  const db = createDatabase();

  const result = await reconcile(db, {
    program: {
      ...program,

      status: "PAUSED",
      pausedAt: now,
    },
  });

  assert.equal(result.activityUpdated, true);
  assert.equal(result.expiredCount, 1);
});

test("corrects activity and expires stamps for suspended memberships", async () => {
  const db = createDatabase({
    member: createMember({
      status: "SUSPENDED",

      suspendedAt: now,
      suspensionReason: "Administrative review",
    }),
  });

  const result = await reconcile(db);

  assert.equal(result.activityUpdated, true);
  assert.equal(result.expiredCount, 1);

  assert.equal(db.snapshot().member.status, "SUSPENDED");
});

test("uses the configured inactivity period", async () => {
  const db = createDatabase();

  const changedProgram = {
    ...program,
    stampInactivityDays: 730,
  };

  const result = await reconcile(db, {
    program: changedProgram,
  });

  assert.equal(result.expiredCount, 0);

  assert.deepEqual(
    result.expiration.expirationAt,
    calculateStampExpiration(olderVisitAt, changedProgram.stampInactivityDays),
  );
});

// Balance and audit integrity.

test("preserves consumed stamps during reconciliation", async () => {
  const consumed = createStamp({
    status: "CONSUMED",
    rewardId: 100,
    consumedAt: olderVisitAt,
  });

  const db = createDatabase({
    stamps: [consumed],
  });

  const result = await reconcile(db);

  assert.equal(result.expiredCount, 0);

  assert.deepEqual(db.snapshot().stamps[0], consumed);
});

test("does not reactivate previously expired stamps", async () => {
  const expired = createStamp({
    status: "EXPIRED",
    expiredAt: correctedExpirationAt,
    reason: "INACTIVITY_EXPIRATION",
  });

  const db = createDatabase({
    stamps: [expired],
  });

  const result = await reconcile(db);

  assert.equal(result.expiredCount, 0);

  assert.deepEqual(db.snapshot().stamps[0], expired);
});

test("preserves permanently reversed stamps", async () => {
  const reversed = createStamp({
    id: 2,
    saleId: 101,

    status: "REVERSED",

    earnedAt: latestVisitAt,
    issuedAt: latestVisitAt,

    reversedAt: now,
    reason: "Full refund",
  });

  const db = createDatabase({
    stamps: [createStamp(), reversed],
  });

  const result = await reconcile(db);

  assert.equal(result.expiredCount, 1);

  assert.deepEqual(db.snapshot().stamps[1], reversed);
});

test("does not expire another member's available stamps", async () => {
  const foreign = createStamp({
    id: 2,
    memberId: 2,
    saleId: 200,
  });

  const db = createDatabase({
    stamps: [createStamp(), foreign],
  });

  const result = await reconcile(db);

  assert.equal(result.expiredCount, 1);

  assert.deepEqual(db.snapshot().stamps[1], foreign);
});

test("creates an immutable expiration audit using corrected activity", async () => {
  const db = createDatabase();

  await reconcile(db);

  const audits = db.snapshot().audits;

  assert.equal(audits.length, 1);

  const audit = audits[0];

  assert.equal(audit.action, "STAMP_EXPIRED");
  assert.equal(audit.entityId, 1);

  assert.equal(audit.idempotencyKey, "loyalty-audit:stamp-expired:1");

  assert.deepEqual(audit.newState, {
    status: "EXPIRED",

    expiredAt: correctedExpirationAt.toISOString(),
  });

  assert.deepEqual(audit.metadata, {
    inactivityDays: 365,

    lastQualifyingVisitAt: olderVisitAt.toISOString(),

    processedAt: now.toISOString(),

    originalProgramVersion: 1,
  });
});

test("updates membership activity before processing expiration", async () => {
  const db = createDatabase();

  await reconcile(db);

  assert.ok(
    db.calls.indexOf("UPDATE_ACTIVITY") < db.calls.indexOf("UPDATE_STAMPS"),
  );

  assert.ok(
    db.calls.indexOf("UPDATE_STAMPS") < db.calls.indexOf("AUDIT:STAMP_EXPIRED"),
  );
});

test("preserves original qualifying visit records", async () => {
  const db = createDatabase();

  const before = db.snapshot().visits;

  await reconcile(db);

  assert.deepEqual(db.snapshot().visits, before);
});

test("preserves original stamp financial snapshots", async () => {
  const db = createDatabase();

  const before = db.snapshot().stamps[0];

  await reconcile(db);

  const after = db.snapshot().stamps[0];

  assert.deepEqual(after, {
    ...before,

    status: "EXPIRED",
    expiredAt: correctedExpirationAt,
    reason: "INACTIVITY_EXPIRATION",
    updatedAt: now,
  });
});

// Rollback and duplicate protection.

test("rolls back activity correction and stamp expiration when auditing fails", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reconcile(db, {
        transactionOptions: {
          failAuditAction: "STAMP_EXPIRED",
        },
      }),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("successfully retries after a failed expiration audit", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(() =>
    reconcile(db, {
      transactionOptions: {
        failAuditAction: "STAMP_EXPIRED",
      },
    }),
  );

  assert.deepEqual(db.snapshot(), before);

  const result = await reconcile(db);

  assert.equal(result.activityUpdated, true);
  assert.equal(result.expiredCount, 1);

  assert.equal(db.snapshot().audits.length, 1);
  assert.equal(db.calls.at(-1), "COMMIT");
});

test("repeated reconciliation does not duplicate expiration adjustments", async () => {
  const db = createDatabase();

  const first = await reconcile(db);

  assert.equal(first.status, "UPDATED");

  const before = db.snapshot();

  const second = await reconcile(db);

  assert.equal(second.status, "UNCHANGED");
  assert.equal(second.activityUpdated, false);
  assert.equal(second.expiredCount, 0);

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.snapshot().audits.length, 1);
});

test("rejects available stamps newer than corrected activity without committing changes", async () => {
  const db = createDatabase({
    stamps: [
      createStamp({
        earnedAt: latestVisitAt,
        issuedAt: latestVisitAt,
      }),
    ],
  });

  const before = db.snapshot();

  await assert.rejects(
    () => reconcile(db),
    /LOYALTY_INCONSISTENT_AVAILABLE_STAMP_ACTIVITY/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

// Input validation.

test("rejects invalid program configuration", async () => {
  const db = createDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reconcile(db, {
        program: {
          ...program,
          stampInactivityDays: 0,
        },
      }),
    /LOYALTY_INVALID_PROGRAM_CONFIGURATION/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects invalid membership identifiers", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      reconcile(db, {
        memberId: 0,
      }),
    /LOYALTY_INVALID_ACTIVITY_MEMBER_ID/,
  );
});

test("rejects invalid processing timestamps", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      reconcile(db, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_ACTIVITY_TIMESTAMP/,
  );
});

test("rejects missing memberships", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      reconcile(db, {
        memberId: 999,
      }),
    /LOYALTY_ACTIVITY_MEMBER_NOT_FOUND/,
  );
});
// Combined qualifying visit reversal,
// stamp reversal and activity reconciliation.

function createFullReversalDatabase(options: DatabaseOptions = {}) {
  return createDatabase({
    member: createMember(),

    visits: [
      createVisit(),

      createVisit({
        id: 2,
        saleId: 101,

        visitedAt: latestVisitAt,
        qualifiedAt: latestVisitAt,

        createdAt: latestVisitAt,
        updatedAt: latestVisitAt,
      }),
    ],

    stamps: [
      createStamp(),

      createStamp({
        id: 2,
        saleId: 101,

        earnedAt: latestVisitAt,
        issuedAt: latestVisitAt,

        createdAt: latestVisitAt,
        updatedAt: latestVisitAt,
      }),
    ],

    ...options,
  });
}

type FullReversalOptions = {
  saleId?: number;
  now?: Date;

  correctedEligibleAmount?: number;
  fullyRefunded?: boolean;

  transactionOptions?: LoyaltyTestTransactionOptions;
};

// Test-only composition of the reversal services.
//
// Financial refund authorization remains outside
// the scope of this test.
//
// Consumed stamps requiring reward adjustments
// must not be committed through this test adapter.

function reverseAndReconcile(
  db: TestDatabase,
  options: FullReversalOptions = {},
) {
  const transactionTime = options.now ?? now;

  const input = {
    memberId: 1,
    saleId: options.saleId ?? 101,

    correctedEligibleAmount: options.correctedEligibleAmount ?? 0,

    fullyRefunded: options.fullyRefunded ?? true,

    reason: "Purchase correction",
    actorUserId: 8,

    programVersion: program.version,

    now: transactionTime,
  };

  return db.transaction(
    transactionTime,

    async (tx) => {
      const visit = await reverseLoyaltyQualifyingVisit(tx, input);

      const stamp = await reverseLoyaltyStamp(tx, input);

      if (stamp.rewardEvaluationRequired) {
        throw new Error("TEST_REWARD_EVALUATION_REQUIRED");
      }

      const activity = await reconcileLoyaltyMemberActivity(tx, {
        program,
        memberId: input.memberId,
        now: transactionTime,
      });

      return {
        visit,
        stamp,
        activity,
      };
    },

    options.transactionOptions,
  );
}

// Successful combined reversals.

test("reverses the latest visit and stamp and corrects membership activity", async () => {
  const db = createFullReversalDatabase();

  const result = await reverseAndReconcile(db);

  assert.equal(result.visit.status, "REVERSED");
  assert.equal(result.stamp.status, "REVERSED");

  assert.equal(result.activity.activityUpdated, true);

  const state = db.snapshot();

  assert.equal(state.visits[1].status, "REVERSED");

  assert.equal(state.stamps[1].status, "REVERSED");

  assert.deepEqual(state.member.lastQualifyingVisitAt, olderVisitAt);

  assert.equal(db.calls.at(-1), "COMMIT");
});

test("expires remaining available stamps using the corrected inactivity deadline", async () => {
  const db = createFullReversalDatabase();

  const result = await reverseAndReconcile(db);

  assert.equal(result.activity.expiredCount, 1);

  assert.deepEqual(result.activity.expiredStampIds, [1]);

  assert.equal(db.snapshot().stamps[0].status, "EXPIRED");

  assert.deepEqual(db.snapshot().stamps[0].expiredAt, correctedExpirationAt);
});

test("records visit reversal stamp reversal and expiration audits", async () => {
  const db = createFullReversalDatabase();

  await reverseAndReconcile(db);

  assert.deepEqual(
    db.snapshot().audits.map((audit) => audit.action),
    ["VISIT_REVERSED", "STAMP_REVERSED", "STAMP_EXPIRED"],
  );
});

test("reverses qualifying activity before correcting membership", async () => {
  const db = createFullReversalDatabase();

  await reverseAndReconcile(db);

  assert.ok(
    db.calls.indexOf("UPDATE_VISIT") < db.calls.indexOf("UPDATE_ACTIVITY"),
  );

  assert.ok(
    db.calls.indexOf("UPDATE_STAMPS") < db.calls.indexOf("UPDATE_ACTIVITY"),
  );

  assert.ok(
    db.calls.indexOf("UPDATE_ACTIVITY") <
      db.calls.indexOf("AUDIT:STAMP_EXPIRED"),
  );
});

test("reversing an older visit preserves the latest qualifying activity", async () => {
  const db = createFullReversalDatabase();

  const result = await reverseAndReconcile(db, {
    saleId: 100,
  });

  assert.equal(result.visit.status, "REVERSED");
  assert.equal(result.stamp.status, "REVERSED");

  assert.equal(result.activity.activityUpdated, false);

  assert.equal(result.activity.expiredCount, 0);

  assert.deepEqual(db.snapshot().member.lastQualifyingVisitAt, latestVisitAt);

  assert.equal(db.snapshot().stamps[1].status, "AVAILABLE");
});

test("clears activity after reversing every remaining qualifying visit", async () => {
  const db = createFullReversalDatabase();

  await reverseAndReconcile(db);

  await reverseAndReconcile(db, {
    saleId: 100,
  });

  const state = db.snapshot();

  assert.equal(state.member.lastQualifyingVisitAt, null);

  assert.ok(state.visits.every((visit) => visit.status === "REVERSED"));

  assert.ok(state.stamps.every((stamp) => stamp.status === "REVERSED"));
});

// Partial refund qualification.

test("preserves activity after a partial refund that still qualifies", async () => {
  const db = createFullReversalDatabase();

  const before = db.snapshot();

  const result = await reverseAndReconcile(db, {
    fullyRefunded: false,
    correctedEligibleAmount: 70000,
  });

  assert.equal(result.visit.status, "PRESERVED");
  assert.equal(result.stamp.status, "PRESERVED");

  assert.equal(result.activity.activityUpdated, false);

  assert.deepEqual(db.snapshot(), before);
});

test("preserves qualification at the exact original purchase minimum", async () => {
  const db = createFullReversalDatabase();

  const before = db.snapshot();

  const result = await reverseAndReconcile(db, {
    fullyRefunded: false,
    correctedEligibleAmount: 60000,
  });

  assert.equal(result.visit.status, "PRESERVED");
  assert.equal(result.stamp.status, "PRESERVED");

  assert.deepEqual(db.snapshot(), before);
});

test("reverses qualifying activity when a partial refund falls below the original minimum", async () => {
  const db = createFullReversalDatabase();

  const result = await reverseAndReconcile(db, {
    fullyRefunded: false,
    correctedEligibleAmount: 59999,
  });

  assert.equal(result.visit.status, "REVERSED");
  assert.equal(result.stamp.status, "REVERSED");

  assert.equal(result.activity.activityUpdated, true);

  assert.equal(result.activity.expiredCount, 1);
});

// Same-day qualifying activity.

test("preserves remaining same-day activity after reversing the stamped purchase", async () => {
  const sameDayVisitAt = new Date("2026-10-20T21:00:00.000Z");

  const db = createFullReversalDatabase({
    member: createMember({
      lastQualifyingVisitAt: sameDayVisitAt,
    }),

    visits: [
      createVisit(),

      createVisit({
        id: 2,
        saleId: 101,

        visitedAt: latestVisitAt,
        qualifiedAt: latestVisitAt,
      }),

      createVisit({
        id: 3,
        saleId: 102,

        visitedAt: sameDayVisitAt,
        qualifiedAt: sameDayVisitAt,

        stampAwarded: false,
      }),
    ],
  });

  const result = await reverseAndReconcile(db);

  assert.equal(result.stamp.status, "REVERSED");

  assert.equal(result.activity.activityUpdated, false);

  assert.equal(result.activity.expiredCount, 0);

  assert.deepEqual(db.snapshot().member.lastQualifyingVisitAt, sameDayVisitAt);
});

test("reverses qualifying activity that originally awarded no stamp", async () => {
  const db = createFullReversalDatabase({
    visits: [
      createVisit(),

      createVisit({
        id: 2,
        saleId: 101,

        visitedAt: latestVisitAt,
        qualifiedAt: latestVisitAt,

        stampAwarded: false,
      }),
    ],

    stamps: [createStamp()],
  });

  const result = await reverseAndReconcile(db);

  assert.equal(result.visit.status, "REVERSED");
  assert.equal(result.stamp.status, "NOT_FOUND");

  assert.equal(result.activity.activityUpdated, true);

  assert.equal(result.activity.expiredCount, 1);
});

// Rollback protection.

test("rolls back all changes when qualifying visit reversal fails", async () => {
  const db = createFullReversalDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reverseAndReconcile(db, {
        transactionOptions: {
          failVisitUpdate: true,
        },
      }),
    /Simulated qualifying visit update failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back all changes on qualifying visit update conflict", async () => {
  const db = createFullReversalDatabase();

  const before = db.snapshot();

  await assert.rejects(() =>
    reverseAndReconcile(db, {
      transactionOptions: {
        visitUpdateConflict: true,
      },
    }),
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back visit reversal when stamp reversal fails", async () => {
  const db = createFullReversalDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reverseAndReconcile(db, {
        transactionOptions: {
          failStampUpdate: true,
        },
      }),
    /Simulated stamp update failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back both reversals when membership activity update fails", async () => {
  const db = createFullReversalDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reverseAndReconcile(db, {
        transactionOptions: {
          failActivityUpdate: true,
        },
      }),
    /Simulated membership activity update failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back both reversals on membership activity conflict", async () => {
  const db = createFullReversalDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reverseAndReconcile(db, {
        transactionOptions: {
          activityUpdateConflict: true,
        },
      }),
    /LOYALTY_MEMBER_ACTIVITY_CONFLICT/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

for (const action of ["VISIT_REVERSED", "STAMP_REVERSED", "STAMP_EXPIRED"]) {
  test(`rolls back the entire reversal when ${action} auditing fails`, async () => {
    const db = createFullReversalDatabase();

    const before = db.snapshot();

    await assert.rejects(
      () =>
        reverseAndReconcile(db, {
          transactionOptions: {
            failAuditAction: action,
          },
        }),
      /Simulated audit write failure/,
    );

    assert.deepEqual(db.snapshot(), before);
    assert.equal(db.calls.at(-1), "ROLLBACK");
  });
}

// Retry and duplicate protection.

test("successfully retries the entire reversal after a failed expiration audit", async () => {
  const db = createFullReversalDatabase();

  const before = db.snapshot();

  await assert.rejects(() =>
    reverseAndReconcile(db, {
      transactionOptions: {
        failAuditAction: "STAMP_EXPIRED",
      },
    }),
  );

  assert.deepEqual(db.snapshot(), before);

  const result = await reverseAndReconcile(db);

  assert.equal(result.visit.status, "REVERSED");
  assert.equal(result.stamp.status, "REVERSED");

  assert.equal(result.activity.expiredCount, 1);

  assert.equal(db.snapshot().audits.length, 3);
  assert.equal(db.calls.at(-1), "COMMIT");
});

test("repeated full reversal does not duplicate activity adjustments or audits", async () => {
  const db = createFullReversalDatabase();

  await reverseAndReconcile(db);

  const before = db.snapshot();

  const result = await reverseAndReconcile(db);

  assert.equal(result.visit.status, "ALREADY_REVERSED");

  assert.equal(result.stamp.status, "ALREADY_REVERSED");

  assert.equal(result.activity.activityUpdated, false);

  assert.equal(result.activity.expiredCount, 0);

  assert.deepEqual(db.snapshot(), before);
});

test("does not commit consumed stamp reversals without reward evaluation", async () => {
  const db = createFullReversalDatabase({
    stamps: [
      createStamp(),

      createStamp({
        id: 2,
        saleId: 101,

        status: "CONSUMED",
        rewardId: 100,

        earnedAt: latestVisitAt,
        issuedAt: latestVisitAt,
        consumedAt: latestVisitAt,
      }),
    ],
  });

  const before = db.snapshot();

  await assert.rejects(
    () => reverseAndReconcile(db),
    /TEST_REWARD_EVALUATION_REQUIRED/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});
// Combined loyalty sale correction service.

import {
  applyLoyaltySaleCorrection,
  type LoyaltySaleCorrectionTransactionInput,
} from "../src/lib/loyalty/sale-correction";

function applyCombinedCorrection(
  db: TestDatabase,
  changes: Partial<LoyaltySaleCorrectionTransactionInput> = {},
  transactionOptions: LoyaltyTestTransactionOptions = {},
) {
  const input: LoyaltySaleCorrectionTransactionInput = {
    program,
    memberId: 1,
    saleId: 100,

    correctedEligibleAmount: 0,
    fullyRefunded: true,

    reason: "Full refund",
    actorUserId: 8,

    now,

    ...changes,
  };

  return db.transaction(
    input.now,
    (tx) => applyLoyaltySaleCorrection(tx, input),
    transactionOptions,
  );
}

function createCombinedCorrectionDatabase() {
  return createDatabase({
    member: createMember({
      lastQualifyingVisitAt: olderVisitAt,
    }),

    stamps: [createStamp()],
    visits: [createVisit()],
  });
}

test("combined correction reverses the original visit and stamp", async () => {
  const db = createCombinedCorrectionDatabase();

  const result = await applyCombinedCorrection(db);

  assert.equal(result.status, "CORRECTED");
  assert.equal(result.reversedVisitId, 1);
  assert.equal(result.reversedStampId, 1);
  assert.equal(result.activityUpdated, true);

  const state = db.snapshot();

  assert.equal(state.visits[0].status, "REVERSED");
  assert.equal(state.stamps[0].status, "REVERSED");
  assert.equal(state.member.lastQualifyingVisitAt, null);
});

test("combined correction preserves purchases at the qualifying minimum", async () => {
  const db = createCombinedCorrectionDatabase();

  const before = db.snapshot();

  const result = await applyCombinedCorrection(db, {
    correctedEligibleAmount: 60000,
    fullyRefunded: false,
    reason: "Partial refund",
  });

  assert.equal(result.status, "UNCHANGED");

  assert.deepEqual(db.snapshot(), before);
});

test("combined correction reverses purchases below the original minimum", async () => {
  const db = createCombinedCorrectionDatabase();

  const result = await applyCombinedCorrection(db, {
    correctedEligibleAmount: 59999,
    fullyRefunded: false,
    reason: "Partial refund",
  });

  assert.equal(result.status, "CORRECTED");
  assert.equal(result.reversedStampId, 1);
  assert.equal(result.reversedVisitId, 1);
});

test("combined correction safely handles sales without loyalty activity", async () => {
  const db = createCombinedCorrectionDatabase();

  const before = db.snapshot();

  const result = await applyCombinedCorrection(db, {
    saleId: 999,
  });

  assert.equal(result.status, "NO_ACTIVITY");

  assert.deepEqual(db.snapshot(), before);
});

test("combined correction rolls back when stamp reversal fails", async () => {
  const db = createCombinedCorrectionDatabase();

  const before = db.snapshot();

  await assert.rejects(() =>
    applyCombinedCorrection(
      db,
      {},
      {
        failStampUpdate: true,
      },
    ),
  );

  assert.deepEqual(db.snapshot(), before);
});

test("combined correction rolls back when membership reconciliation fails", async () => {
  const db = createCombinedCorrectionDatabase();

  const before = db.snapshot();

  await assert.rejects(() =>
    applyCombinedCorrection(
      db,
      {},
      {
        failActivityUpdate: true,
      },
    ),
  );

  assert.deepEqual(db.snapshot(), before);
});

test("combined correction rolls back when reversal auditing fails", async () => {
  const db = createCombinedCorrectionDatabase();

  const before = db.snapshot();

  await assert.rejects(() =>
    applyCombinedCorrection(
      db,
      {},
      {
        failAuditAction: "STAMP_REVERSED",
      },
    ),
  );

  assert.deepEqual(db.snapshot(), before);
});

test("combined correction retries do not duplicate loyalty adjustments", async () => {
  const db = createCombinedCorrectionDatabase();

  const first = await applyCombinedCorrection(db);

  assert.equal(first.status, "CORRECTED");

  const committed = db.snapshot();

  const second = await applyCombinedCorrection(db);

  assert.equal(second.status, "UNCHANGED");

  assert.deepEqual(db.snapshot(), committed);
});
