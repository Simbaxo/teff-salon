import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyQualifyingVisit,
  LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  accumulateLoyaltyStamp,
  type LoyaltyStampAccumulationInput,
} from "../src/lib/loyalty/stamp-accumulation";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyStampRecord,
} from "../src/lib/loyalty/types";

const enrolledAt = new Date("2025-10-01T15:00:00.000Z");

const now = new Date("2026-11-25T15:00:00.000Z");

const program: LoyaltyProgramConfig = {
  id: LOYALTY_PROGRAM_ID,
  ...LOYALTY_DEFAULTS,
  status: "ACTIVE",
  launchedAt: enrolledAt,
  pausedAt: null,
  createdAt: enrolledAt,
  updatedAt: now,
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
  updatedAt: now,
};

const validInput: LoyaltyStampAccumulationInput = {
  program,
  member,
  customerId: 10,
  saleId: 100,
  visitAt: now,
  now,
  saleCompleted: true,
  purchase: {
    customerId: 10,
    eligibleSubtotal: 80000,
    excludedSubtotal: 0,
    allocatedRegularDiscount: 0,
    allocatedLoyaltyDiscount: 0,
    finalEligibleAmount: 80000,
  },
  usedLoyaltyReward: false,
  actorUserId: 1,
};

type MockOptions = {
  member?: LoyaltyMemberRecord;
  stamps?: LoyaltyStampRecord[];
  visits?: LoyaltyQualifyingVisit[];
  failAuditAction?: string;
  failVisitWrite?: boolean;
  failStampWrite?: boolean;
  failActivityUpdate?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const storedMember = {
    ...(options.member ?? member),
  };

  const stamps = (options.stamps ?? []).map((stamp) => ({ ...stamp }));

  const visits = (options.visits ?? []).map((visit) => ({ ...visit }));

  const audits: LoyaltyAuditLog[] = [];

  const tx = {
    loyaltyReviewCase: {
      findMany: async () => [],
    },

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
          stamps.find(
            (stamp) =>
              stamp.memberId === identity.memberId &&
              stamp.saleId === identity.saleId,
          ) ?? null
        );
      },

      findMany: async (args: {
        where: {
          memberId: number;
          visitDate?: string;
          status: string | { in: string[] };
        };
        take?: number;
      }) => {
        calls.push("FIND_STAMPS");

        const status = args.where.status;

        const records = stamps.filter(
          (stamp) =>
            stamp.memberId === args.where.memberId &&
            (args.where.visitDate === undefined ||
              stamp.visitDate === args.where.visitDate) &&
            (typeof status === "string"
              ? stamp.status === status
              : status.in.includes(stamp.status)),
        );

        return records
          .sort((a, b) => a.id - b.id)
          .slice(0, args.take ?? records.length);
      },

      count: async (args: {
        where: {
          memberId: number;
          status: string;
        };
      }) => {
        calls.push("COUNT_STAMPS");

        return stamps.filter(
          (stamp) =>
            stamp.memberId === args.where.memberId &&
            stamp.status === args.where.status,
        ).length;
      },

      create: async (args: {
        data: Omit<
          LoyaltyStampRecord,
          | "id"
          | "rewardId"
          | "consumedAt"
          | "expiredAt"
          | "reversedAt"
          | "reason"
          | "createdAt"
          | "updatedAt"
        >;
      }) => {
        calls.push("CREATE_STAMP");

        if (options.failStampWrite) {
          throw new Error("Simulated stamp write failure");
        }

        const record: LoyaltyStampRecord = {
          ...args.data,
          id: Math.max(0, ...stamps.map((stamp) => stamp.id)) + 1,
          rewardId: null,
          consumedAt: null,
          expiredAt: null,
          reversedAt: null,
          reason: null,
          createdAt: now,
          updatedAt: now,
        };

        stamps.push(record);

        return record;
      },

      updateMany: async (args: {
        where: {
          id: number;
          memberId: number;
          status: string;
          rewardId: null;
          consumedAt: null;
          expiredAt: null;
          reversedAt: null;
        };
        data: Partial<LoyaltyStampRecord>;
      }) => {
        calls.push("UPDATE_STAMP");

        const record = stamps.find(
          (stamp) =>
            stamp.id === args.where.id &&
            stamp.memberId === args.where.memberId &&
            stamp.status === args.where.status &&
            stamp.rewardId === null &&
            stamp.consumedAt === null &&
            stamp.expiredAt === null &&
            stamp.reversedAt === null,
        );

        if (!record) {
          return { count: 0 };
        }

        Object.assign(record, args.data);

        return { count: 1 };
      },
    },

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

        const identity = args.where.memberId_saleId;

        return (
          visits.find(
            (visit) =>
              visit.memberId === identity.memberId &&
              visit.saleId === identity.saleId,
          ) ?? null
        );
      },

      create: async (args: {
        data: Omit<
          LoyaltyQualifyingVisit,
          "id" | "reversedAt" | "reversalReason" | "createdAt" | "updatedAt"
        >;
      }) => {
        calls.push("CREATE_VISIT");

        if (options.failVisitWrite) {
          throw new Error("Simulated visit write failure");
        }

        const record: LoyaltyQualifyingVisit = {
          ...args.data,
          id: Math.max(0, ...visits.map((visit) => visit.id)) + 1,
          reversedAt: null,
          reversalReason: null,
          createdAt: now,
          updatedAt: now,
        };

        visits.push(record);

        return record;
      },
    },

    loyaltyMember: {
      updateMany: async (args: {
        where: {
          id: number;
          customerId: number;
          status: string;
          lastQualifyingVisitAt: Date | null;
        };
        data: {
          lastQualifyingVisitAt: Date;
        };
      }) => {
        calls.push("UPDATE_ACTIVITY");

        if (options.failActivityUpdate) {
          return { count: 0 };
        }

        if (
          storedMember.id !== args.where.id ||
          storedMember.customerId !== args.where.customerId ||
          storedMember.status !== args.where.status ||
          (storedMember.lastQualifyingVisitAt?.getTime() ?? null) !==
            (args.where.lastQualifyingVisitAt?.getTime() ?? null)
        ) {
          return { count: 0 };
        }

        Object.assign(storedMember, args.data);

        return { count: 1 };
      },

      findUnique: async (args: {
        where: {
          id: number;
        };
      }) => {
        calls.push("LOAD_MEMBER");

        return storedMember.id === args.where.id ? { ...storedMember } : null;
      },
    },

    loyaltyAuditLog: {
      findUnique: async (args: {
        where: {
          idempotencyKey: string;
        };
      }) => {
        calls.push("FIND_AUDIT");

        return (
          audits.find(
            (audit) => audit.idempotencyKey === args.where.idempotencyKey,
          ) ?? null
        );
      },

      create: async (args: { data: Record<string, unknown> }) => {
        calls.push(`AUDIT:${args.data.action}`);

        if (options.failAuditAction === args.data.action) {
          throw new Error("Simulated audit write failure");
        }

        const audit = {
          ...args.data,
          id: audits.length + 1,
          createdAt: now,
        } as unknown as LoyaltyAuditLog;

        audits.push(audit);

        return audit;
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    stamps,
    visits,
    audits,
    storedMember,
  };
}

function accumulate(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyStampAccumulationInput> = {},
) {
  return accumulateLoyaltyStamp(tx, {
    ...validInput,
    ...changes,
  });
}

function oldStamp(
  id: number,
  changes: Partial<LoyaltyStampRecord> = {},
): LoyaltyStampRecord {
  const earnedAt = new Date(Date.UTC(2025, 10, id + 10, 15));

  return {
    id,
    memberId: 1,
    saleId: 200 + id,
    rewardId: null,
    status: "AVAILABLE",
    source: "CHECKOUT",
    visitDate: earnedAt.toISOString().slice(0, 10),
    qualifyingAmount: 60000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,
    earnedAt,
    issuedAt: earnedAt,
    consumedAt: null,
    expiredAt: null,
    reversedAt: null,
    reason: null,
    idempotencyKey: `loyalty-stamp:checkout:1:${200 + id}`,
    createdAt: earnedAt,
    updatedAt: earnedAt,
    ...changes,
  };
}

test("awards a stamp and records qualifying activity", async () => {
  const db = createMockTransaction();

  const result = await accumulate(db.tx);

  assert.equal(result.status, "AWARDED");
  assert.equal(result.reason, null);
  assert.equal(result.stamp?.qualifyingAmount, 80000);
  assert.equal(result.qualifyingVisit?.stampAwarded, true);
  assert.equal(result.activityUpdated, true);

  assert.equal(db.stamps.length, 1);
  assert.equal(db.visits.length, 1);
  assert.equal(db.audits.length, 2);

  assert.equal(result.member.lastQualifyingVisitAt?.getTime(), now.getTime());
});

test("creates the correct stamp and visit audit actions", async () => {
  const db = createMockTransaction();

  await accumulate(db.tx);

  assert.deepEqual(
    db.audits.map((audit) => audit.action),
    ["STAMP_EARNED", "VISIT_QUALIFIED"],
  );
});

test("preserves the original financial qualification terms", async () => {
  const db = createMockTransaction();

  const result = await accumulate(db.tx);

  assert.equal(result.stamp?.minimumQualifyingPurchase, 60000);

  assert.equal(result.qualifyingVisit?.minimumQualifyingPurchase, 60000);

  assert.equal(result.qualifyingVisit?.programVersion, 1);
});

test("records a second qualifying purchase without awarding another stamp", async () => {
  const db = createMockTransaction();

  const first = await accumulate(db.tx);

  const later = new Date("2026-11-25T19:00:00.000Z");

  const second = await accumulate(db.tx, {
    member: first.member,
    saleId: 101,
    visitAt: later,
    now: later,
  });

  assert.equal(second.status, "SKIPPED");

  assert.equal(second.reason, "DAILY_STAMP_LIMIT_REACHED");

  assert.equal(second.stamp, null);
  assert.equal(second.qualifyingVisit?.stampAwarded, false);
  assert.equal(second.activityUpdated, true);

  assert.equal(db.stamps.length, 1);
  assert.equal(db.visits.length, 2);
  assert.equal(db.audits.length, 3);

  assert.equal(second.member.lastQualifyingVisitAt?.getTime(), later.getTime());
});

test("does not duplicate stamps or qualifying visits during retries", async () => {
  const db = createMockTransaction();

  const first = await accumulate(db.tx);

  const retry = await accumulate(db.tx, {
    member: first.member,
    now: new Date("2026-11-25T16:00:00.000Z"),
  });

  assert.equal(retry.status, "DUPLICATE");

  assert.equal(retry.reason, "SALE_ALREADY_PROCESSED");

  assert.equal(retry.activityUpdated, false);
  assert.equal(db.stamps.length, 1);
  assert.equal(db.visits.length, 1);
  assert.equal(db.audits.length, 2);
});

test("does not extend inactivity when retrying a visit without a stamp", async () => {
  const db = createMockTransaction();

  const first = await accumulate(db.tx);

  const later = new Date("2026-11-25T19:00:00.000Z");

  const second = await accumulate(db.tx, {
    member: first.member,
    saleId: 101,
    visitAt: later,
    now: later,
  });

  const retry = await accumulate(db.tx, {
    member: second.member,
    saleId: 101,
    visitAt: later,
    now: new Date("2026-11-25T20:00:00.000Z"),
  });

  assert.equal(retry.status, "DUPLICATE");
  assert.equal(retry.stamp, null);
  assert.equal(retry.activityUpdated, false);

  assert.equal(retry.member.lastQualifyingVisitAt?.getTime(), later.getTime());

  assert.equal(db.visits.length, 2);
  assert.equal(db.audits.length, 3);
});

test("recognizes duplicate visits on subsequent calendar days", async () => {
  const db = createMockTransaction();

  const first = await accumulate(db.tx);

  const retry = await accumulate(db.tx, {
    member: first.member,
    now: new Date("2026-11-26T15:00:00.000Z"),
  });

  assert.equal(retry.status, "DUPLICATE");
  assert.equal(retry.activityUpdated, false);
  assert.equal(db.visits.length, 1);
});

test("recognizes duplicate activity after a program configuration change", async () => {
  const db = createMockTransaction();

  const first = await accumulate(db.tx);

  const retry = await accumulate(db.tx, {
    member: first.member,
    program: {
      ...program,
      version: 2,
      minimumQualifyingPurchase: 100000,
    },
  });

  assert.equal(retry.status, "DUPLICATE");

  assert.equal(retry.qualifyingVisit?.programVersion, 1);
});

test("recognizes previously credited visits while paused", async () => {
  const db = createMockTransaction();

  const first = await accumulate(db.tx);

  const retry = await accumulate(db.tx, {
    member: first.member,
    program: {
      ...program,
      status: "PAUSED",
    },
  });

  assert.equal(retry.status, "DUPLICATE");
  assert.equal(db.stamps.length, 1);
});

test("rejects conflicting qualifying purchase amounts", async () => {
  const db = createMockTransaction();

  const first = await accumulate(db.tx);

  await assert.rejects(
    () =>
      accumulate(db.tx, {
        member: first.member,
        purchase: {
          ...validInput.purchase,
          eligibleSubtotal: 90000,
          finalEligibleAmount: 90000,
        },
      }),
    /LOYALTY_QUALIFYING_VISIT_CONFLICT/,
  );

  assert.equal(db.stamps.length, 1);
  assert.equal(db.visits.length, 1);
});

test("rejects conflicting original visit timestamps", async () => {
  const db = createMockTransaction();

  const first = await accumulate(db.tx);

  const later = new Date("2026-11-25T16:00:00.000Z");

  await assert.rejects(
    () =>
      accumulate(db.tx, {
        member: first.member,
        visitAt: later,
        now: later,
      }),
    /LOYALTY_QUALIFYING_VISIT_CONFLICT/,
  );
});

test("does not restore previously reversed qualifying activity", async () => {
  const db = createMockTransaction();

  const first = await accumulate(db.tx);

  db.visits[0].status = "REVERSED";
  db.visits[0].reversedAt = now;
  db.visits[0].reversalReason = "FULL_REFUND";

  const retry = await accumulate(db.tx, {
    member: first.member,
  });

  assert.equal(retry.status, "DUPLICATE");

  assert.equal(retry.qualifyingVisit?.status, "REVERSED");

  assert.equal(retry.activityUpdated, false);
  assert.equal(db.visits.length, 1);
});

test("does not award stamps below the minimum purchase", async () => {
  const db = createMockTransaction();

  const result = await accumulate(db.tx, {
    purchase: {
      ...validInput.purchase,
      eligibleSubtotal: 59999,
      finalEligibleAmount: 59999,
    },
  });

  assert.equal(result.status, "SKIPPED");

  assert.equal(result.reason, "MINIMUM_PURCHASE_NOT_MET");

  assert.equal(db.stamps.length, 0);
  assert.equal(db.visits.length, 0);
  assert.equal(db.audits.length, 0);
  assert.equal(result.activityUpdated, false);
});

test("awards a stamp at the exact minimum purchase", async () => {
  const db = createMockTransaction();

  const result = await accumulate(db.tx, {
    purchase: {
      ...validInput.purchase,
      eligibleSubtotal: 60000,
      finalEligibleAmount: 60000,
    },
  });

  assert.equal(result.status, "AWARDED");
});

test("awards a stamp after a qualifying reward redemption", async () => {
  const db = createMockTransaction();

  const result = await accumulate(db.tx, {
    usedLoyaltyReward: true,
    purchase: {
      ...validInput.purchase,
      eligibleSubtotal: 100000,
      allocatedLoyaltyDiscount: 20000,
      finalEligibleAmount: 80000,
    },
  });

  assert.equal(result.status, "AWARDED");

  assert.equal(result.qualifyingVisit?.qualifyingAmount, 80000);
});

test("does not award stamps for discounted purchases below the minimum", async () => {
  const db = createMockTransaction();

  const result = await accumulate(db.tx, {
    usedLoyaltyReward: true,
    purchase: {
      ...validInput.purchase,
      eligibleSubtotal: 60000,
      allocatedLoyaltyDiscount: 6000,
      finalEligibleAmount: 54000,
    },
  });

  assert.equal(result.status, "SKIPPED");

  assert.equal(result.reason, "MINIMUM_PURCHASE_NOT_MET");

  assert.equal(db.visits.length, 0);
});

test("does not create qualifying activity in DRAFT mode", async () => {
  const db = createMockTransaction();

  const result = await accumulate(db.tx, {
    program: {
      ...program,
      status: "DRAFT",
    },
  });

  assert.equal(result.reason, "PROGRAM_INACTIVE");
  assert.equal(db.stamps.length, 0);
  assert.equal(db.visits.length, 0);
});

test("does not create qualifying activity in PAUSED mode", async () => {
  const db = createMockTransaction();

  const result = await accumulate(db.tx, {
    program: {
      ...program,
      status: "PAUSED",
    },
  });

  assert.equal(result.reason, "PROGRAM_PAUSED");
  assert.equal(db.stamps.length, 0);
  assert.equal(db.visits.length, 0);
});

test("does not award stamps to suspended members", async () => {
  const db = createMockTransaction();

  const result = await accumulate(db.tx, {
    member: {
      ...member,
      status: "SUSPENDED",
    },
  });

  assert.equal(result.reason, "MEMBER_SUSPENDED");
  assert.equal(db.visits.length, 0);
});

test("does not record incomplete sales", async () => {
  const db = createMockTransaction();

  const result = await accumulate(db.tx, {
    saleCompleted: false,
  });

  assert.equal(result.reason, "SALE_NOT_COMPLETED");
  assert.equal(db.visits.length, 0);
});

test("rejects purchases belonging to another customer", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      accumulate(db.tx, {
        purchase: {
          ...validInput.purchase,
          customerId: 999,
        },
      }),
    /LOYALTY_INVALID_STAMP_IDENTITY/,
  );

  assert.deepEqual(db.calls, []);
});

test("rejects new historical visits through ordinary checkout", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      accumulate(db.tx, {
        visitAt: new Date("2026-11-24T15:00:00.000Z"),
      }),
    /LOYALTY_HISTORICAL_CHECKOUT_NOT_SUPPORTED/,
  );
});

test("rejects visits occurring before program launch", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      accumulate(db.tx, {
        program: {
          ...program,
          launchedAt: new Date("2026-11-25T16:00:00.000Z"),
        },
      }),
    /LOYALTY_INVALID_VISIT_LIFECYCLE/,
  );
});

test("rejects out-of-order qualifying activity", async () => {
  const activeMember = {
    ...member,
    lastQualifyingVisitAt: new Date("2026-11-25T16:00:00.000Z"),
  };

  const db = createMockTransaction({
    member: activeMember,
  });

  await assert.rejects(
    () =>
      accumulate(db.tx, {
        member: activeMember,
        now: new Date("2026-11-25T17:00:00.000Z"),
      }),
    /LOYALTY_OUT_OF_ORDER_VISIT/,
  );
});

test("expires old available stamps before awarding a new stamp", async () => {
  const inactiveMember = {
    ...member,
    lastQualifyingVisitAt: new Date("2025-11-25T15:00:00.000Z"),
  };

  const db = createMockTransaction({
    member: inactiveMember,
    stamps: [oldStamp(1), oldStamp(2), oldStamp(3), oldStamp(4)],
  });

  const result = await accumulate(db.tx, {
    member: inactiveMember,
  });

  assert.equal(result.status, "AWARDED");

  assert.deepEqual(result.expiredStampIds, [1, 2, 3, 4]);

  assert.equal(
    db.stamps.filter((stamp) => stamp.status === "EXPIRED").length,
    4,
  );

  assert.equal(
    db.stamps.filter((stamp) => stamp.status === "AVAILABLE").length,
    1,
  );

  assert.equal(db.audits.length, 6);

  assert.ok(
    db.calls.indexOf("UPDATE_STAMP") < db.calls.indexOf("CREATE_STAMP"),
  );

  assert.ok(
    db.calls.indexOf("CREATE_VISIT") < db.calls.indexOf("UPDATE_ACTIVITY"),
  );
});

test("preserves consumed stamps during inactivity expiration", async () => {
  const inactiveMember = {
    ...member,
    lastQualifyingVisitAt: new Date("2025-11-25T15:00:00.000Z"),
  };

  const db = createMockTransaction({
    member: inactiveMember,
    stamps: [
      oldStamp(1),
      oldStamp(2, {
        status: "CONSUMED",
        rewardId: 200,
        consumedAt: enrolledAt,
      }),
    ],
  });

  const result = await accumulate(db.tx, {
    member: inactiveMember,
  });

  assert.deepEqual(result.expiredStampIds, [1]);

  assert.equal(db.stamps.find((stamp) => stamp.id === 2)?.status, "CONSUMED");
});

test("rejects an existing stamp without a qualifying visit record", async () => {
  const db = createMockTransaction({
    stamps: [
      oldStamp(1, {
        saleId: 100,
        visitDate: "2026-11-25",
        earnedAt: now,
      }),
    ],
  });

  await assert.rejects(
    () => accumulate(db.tx),
    /LOYALTY_STAMP_WITHOUT_QUALIFYING_VISIT/,
  );
});

test("rejects missing stamp history for a credited qualifying visit", async () => {
  const db = createMockTransaction();

  const first = await accumulate(db.tx);

  db.stamps.splice(0);

  await assert.rejects(
    () =>
      accumulate(db.tx, {
        member: first.member,
      }),
    /LOYALTY_VISIT_STAMP_INCONSISTENCY/,
  );
});

test("propagates stamp creation failures", async () => {
  const db = createMockTransaction({
    failStampWrite: true,
  });

  await assert.rejects(
    () => accumulate(db.tx),
    /Simulated stamp write failure/,
  );

  assert.equal(db.visits.length, 0);
  assert.equal(db.audits.length, 0);
});

test("propagates qualifying visit creation failures", async () => {
  const db = createMockTransaction({
    failVisitWrite: true,
  });

  await assert.rejects(
    () => accumulate(db.tx),
    /Simulated visit write failure/,
  );

  assert.equal(db.calls.includes("UPDATE_ACTIVITY"), false);
});

test("propagates stamp audit failures", async () => {
  const db = createMockTransaction({
    failAuditAction: "STAMP_EARNED",
  });

  await assert.rejects(
    () => accumulate(db.tx),
    /Simulated audit write failure/,
  );

  assert.equal(db.visits.length, 0);
});

test("propagates qualifying visit audit failures", async () => {
  const db = createMockTransaction({
    failAuditAction: "VISIT_QUALIFIED",
  });

  await assert.rejects(
    () => accumulate(db.tx),
    /Simulated audit write failure/,
  );

  assert.equal(db.calls.includes("UPDATE_ACTIVITY"), false);
});

test("propagates membership activity update conflicts", async () => {
  const db = createMockTransaction({
    failActivityUpdate: true,
  });

  await assert.rejects(
    () => accumulate(db.tx),
    /LOYALTY_MEMBER_ACTIVITY_CONFLICT/,
  );
});

test("rejects future visit timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      accumulate(db.tx, {
        visitAt: new Date("2026-11-26T15:00:00.000Z"),
      }),
    /LOYALTY_INVALID_VISIT_TIMESTAMP/,
  );

  assert.deepEqual(db.calls, []);
});

test("does not mutate the supplied accumulation input", async () => {
  const original = JSON.stringify(validInput);

  const db = createMockTransaction();

  await accumulate(db.tx);

  assert.equal(JSON.stringify(validInput), original);
});
