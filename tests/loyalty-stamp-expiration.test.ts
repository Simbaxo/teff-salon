import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma, LoyaltyAuditLog } from "../src/generated/prisma/client";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  expireInactiveLoyaltyStamps,
  type LoyaltyStampExpirationInput,
} from "../src/lib/loyalty/stamp-expiration";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyStampRecord,
} from "../src/lib/loyalty/types";

const lastVisit = new Date("2025-11-25T15:00:00.000Z");

const now = new Date("2026-11-25T15:00:00.000Z");

const enrolledAt = new Date("2025-11-01T15:00:00.000Z");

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
  lastQualifyingVisitAt: lastVisit,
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

function stamp(
  id: number,
  changes: Partial<LoyaltyStampRecord> = {},
): LoyaltyStampRecord {
  return {
    id,
    memberId: 1,
    saleId: 100 + id,
    rewardId: null,
    status: "AVAILABLE",
    source: "CHECKOUT",
    visitDate: `2025-11-${String(id + 10).padStart(2, "0")}`,
    qualifyingAmount: 60000,
    minimumQualifyingPurchase: 60000,
    programVersion: 1,
    earnedAt: new Date(Date.UTC(2025, 10, id + 10, 15)),
    issuedAt: lastVisit,
    consumedAt: null,
    expiredAt: null,
    reversedAt: null,
    reason: null,
    idempotencyKey: `test-stamp:${id}`,
    createdAt: lastVisit,
    updatedAt: lastVisit,
    ...changes,
  };
}

type MockOptions = {
  updateCount?: number;
  failAudit?: boolean;
};

function createMockTransaction(
  records: LoyaltyStampRecord[] = [stamp(1), stamp(2), stamp(3), stamp(4)],
  options: MockOptions = {},
) {
  const calls: string[] = [];
  const audits: Record<string, unknown>[] = [];

  // Clone records so test fixtures remain unchanged.
  const storedStamps = records.map((record) => ({ ...record }));

  const tx = {
    loyaltyStamp: {
      count: async (args: {
        where: {
          memberId: number;
          status: string;
        };
      }) => {
        calls.push("COUNT_STAMPS");

        return storedStamps.filter(
          (record) =>
            record.memberId === args.where.memberId &&
            record.status === args.where.status,
        ).length;
      },

      findMany: async (args: {
        where: {
          memberId: number;
          status: string;
        };
      }) => {
        calls.push("FIND_STAMPS");

        return storedStamps
          .filter(
            (record) =>
              record.memberId === args.where.memberId &&
              record.status === args.where.status,
          )
          .sort((first, second) => first.id - second.id);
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

        data: {
          status: "EXPIRED";
          expiredAt: Date;
          reason: string;
        };
      }) => {
        calls.push(`EXPIRE_STAMP:${args.where.id}`);

        if (options.updateCount !== undefined) {
          return {
            count: options.updateCount,
          };
        }

        const record = storedStamps.find(
          (item) =>
            item.id === args.where.id &&
            item.memberId === args.where.memberId &&
            item.status === args.where.status &&
            item.rewardId === null &&
            item.consumedAt === null &&
            item.expiredAt === null &&
            item.reversedAt === null,
        );

        if (!record) {
          return { count: 0 };
        }

        Object.assign(record, args.data);

        return { count: 1 };
      },
    },

    loyaltyAuditLog: {
      findUnique: async () => {
        calls.push("FIND_AUDIT");
        return null;
      },

      create: async (args: { data: Record<string, unknown> }) => {
        calls.push("CREATE_AUDIT");

        if (options.failAudit) {
          throw new Error("Simulated audit failure");
        }

        audits.push(args.data);

        return {
          ...args.data,
          id: audits.length,
          createdAt: now,
        } as unknown as LoyaltyAuditLog;
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    storedStamps,
    audits,
  };
}

function expire(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyStampExpirationInput> = {},
) {
  return expireInactiveLoyaltyStamps(tx, {
    program,
    member,
    now,
    ...changes,
  });
}

test("expires all available stamps at the inactivity deadline", async () => {
  const { tx, storedStamps, audits } = createMockTransaction();

  const result = await expire(tx);

  assert.equal(result.expiredCount, 4);
  assert.equal(result.inactivityDeadlineReached, true);

  assert.deepEqual(result.expiredStampIds, [1, 2, 3, 4]);

  assert.ok(storedStamps.every((record) => record.status === "EXPIRED"));

  assert.equal(audits.length, 4);
});

test("does not query stamps before the inactivity deadline", async () => {
  const { tx, calls } = createMockTransaction();

  const result = await expire(tx, {
    now: new Date(now.getTime() - 1),
  });

  assert.equal(result.expiredCount, 0);
  assert.equal(result.inactivityDeadlineReached, false);
  assert.deepEqual(calls, []);
});

test("preserves the original expiration deadline when processing late", async () => {
  const { tx, storedStamps } = createMockTransaction();

  const result = await expire(tx, {
    now: new Date("2026-12-01T15:00:00.000Z"),
  });

  assert.equal(result.expirationAt?.toISOString(), now.toISOString());

  assert.ok(
    storedStamps.every(
      (record) => record.expiredAt?.getTime() === now.getTime(),
    ),
  );
});

test("does not expire consumed stamps", async () => {
  const { tx, storedStamps } = createMockTransaction([
    stamp(1),
    stamp(2, {
      status: "CONSUMED",
      rewardId: 200,
      consumedAt: lastVisit,
    }),
  ]);

  const result = await expire(tx);

  assert.equal(result.expiredCount, 1);

  assert.equal(storedStamps[1].status, "CONSUMED");
});

test("does not modify reversed stamps", async () => {
  const { tx, storedStamps } = createMockTransaction([
    stamp(1, {
      status: "REVERSED",
      reversedAt: lastVisit,
    }),
  ]);

  const result = await expire(tx);

  assert.equal(result.expiredCount, 0);

  assert.equal(storedStamps[0].status, "REVERSED");
});

test("does not expire stamps belonging to other members", async () => {
  const { tx, storedStamps } = createMockTransaction([
    stamp(1),
    stamp(2, {
      memberId: 2,
    }),
  ]);

  const result = await expire(tx);

  assert.equal(result.expiredCount, 1);

  assert.equal(storedStamps[1].status, "AVAILABLE");
});

test("repeated expiration does not create duplicate audit records", async () => {
  const { tx, audits } = createMockTransaction();

  const first = await expire(tx);
  const second = await expire(tx);

  assert.equal(first.expiredCount, 4);
  assert.equal(second.expiredCount, 0);
  assert.equal(audits.length, 4);
});

test("creates one immutable audit event per expired stamp", async () => {
  const { tx, audits } = createMockTransaction();

  await expire(tx);

  assert.ok(
    audits.every(
      (audit) =>
        audit.action === "STAMP_EXPIRED" &&
        audit.memberId === member.id &&
        audit.actorUserId === null,
    ),
  );

  assert.deepEqual(
    audits.map((audit) => audit.idempotencyKey),
    [
      "loyalty-audit:stamp-expired:1",
      "loyalty-audit:stamp-expired:2",
      "loyalty-audit:stamp-expired:3",
      "loyalty-audit:stamp-expired:4",
    ],
  );
});

test("does not automatically expire stamps in DRAFT mode", async () => {
  const { tx, calls } = createMockTransaction();

  const result = await expire(tx, {
    program: {
      ...program,
      status: "DRAFT",
    },
  });

  assert.equal(result.expiredCount, 0);
  assert.deepEqual(calls, []);
});

test("continues inactivity expiration in PAUSED mode", async () => {
  const { tx } = createMockTransaction();

  const result = await expire(tx, {
    program: {
      ...program,
      status: "PAUSED",
      pausedAt: now,
    },
  });

  assert.equal(result.expiredCount, 4);
});

test("supports memberships without any qualifying activity", async () => {
  const { tx, calls } = createMockTransaction([]);

  const result = await expire(tx, {
    member: {
      ...member,
      lastQualifyingVisitAt: null,
    },
  });

  assert.equal(result.expiredCount, 0);
  assert.equal(result.expirationAt, null);

  assert.deepEqual(calls, ["COUNT_STAMPS"]);
});

test("rejects available stamps without qualifying activity", async () => {
  const { tx } = createMockTransaction();

  await assert.rejects(
    () =>
      expire(tx, {
        member: {
          ...member,
          lastQualifyingVisitAt: null,
        },
      }),
    /LOYALTY_MISSING_QUALIFYING_ACTIVITY/,
  );
});

test("respects the configured inactivity period", async () => {
  const { tx, calls } = createMockTransaction();

  const result = await expire(tx, {
    program: {
      ...program,
      stampInactivityDays: 400,
    },
  });

  assert.equal(result.expiredCount, 0);
  assert.deepEqual(calls, []);
});

test("rejects invalid program configurations", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      expire(tx, {
        program: {
          ...program,
          stampInactivityDays: 0,
        },
      }),
    /LOYALTY_INVALID_PROGRAM_CONFIGURATION/,
  );

  assert.deepEqual(calls, []);
});

test("rejects invalid member identifiers", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      expire(tx, {
        member: {
          ...member,
          id: 0,
        },
      }),
    /LOYALTY_INVALID_MEMBER_ID/,
  );

  assert.deepEqual(calls, []);
});

test("rejects invalid processing timestamps", async () => {
  const { tx, calls } = createMockTransaction();

  await assert.rejects(
    () =>
      expire(tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_EXPIRATION_TIMESTAMP/,
  );

  assert.deepEqual(calls, []);
});

test("rejects future qualifying activity", async () => {
  const { tx } = createMockTransaction();

  await assert.rejects(
    () =>
      expire(tx, {
        member: {
          ...member,
          lastQualifyingVisitAt: new Date("2027-01-01"),
        },
      }),
    /LOYALTY_INVALID_LAST_QUALIFYING_VISIT/,
  );
});

test("rejects inconsistent available stamps before writing", async () => {
  const { tx, calls } = createMockTransaction([
    stamp(1),
    stamp(2, {
      rewardId: 200,
    }),
  ]);

  await assert.rejects(
    () => expire(tx),
    /LOYALTY_INCONSISTENT_AVAILABLE_STAMP/,
  );

  assert.deepEqual(calls, ["FIND_STAMPS"]);
});

test("rejects stamps earned after recorded qualifying activity", async () => {
  const { tx, calls } = createMockTransaction([
    stamp(1, {
      earnedAt: now,
    }),
  ]);

  await assert.rejects(
    () => expire(tx),
    /LOYALTY_INCONSISTENT_AVAILABLE_STAMP/,
  );

  assert.deepEqual(calls, ["FIND_STAMPS"]);
});

test("propagates unexpected stamp update conflicts", async () => {
  const { tx, audits } = createMockTransaction([stamp(1)], { updateCount: 0 });

  await assert.rejects(() => expire(tx), /LOYALTY_STAMP_EXPIRATION_CONFLICT/);

  assert.equal(audits.length, 0);
});

test("propagates audit failures to the surrounding transaction", async () => {
  const { tx } = createMockTransaction([stamp(1)], { failAudit: true });

  await assert.rejects(() => expire(tx), /Simulated audit failure/);
});

test("does not mutate the supplied membership", async () => {
  const original = JSON.stringify(member);

  const { tx } = createMockTransaction();

  await expire(tx);

  assert.equal(JSON.stringify(member), original);
});
