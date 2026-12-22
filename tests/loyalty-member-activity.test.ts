import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyMember,
  LoyaltyQualifyingVisit,
} from "../src/generated/prisma/client";

import { recalculateLoyaltyMemberActivity } from "../src/lib/loyalty/member-activity";

import { getLoyaltyLocalDate } from "../src/lib/loyalty/dates";

const enrolledAt = new Date("2026-10-01T15:00:00.000Z");

const olderVisitAt = new Date("2026-11-10T15:00:00.000Z");
const latestVisitAt = new Date("2026-11-20T15:00:00.000Z");

const now = new Date("2026-11-25T18:00:00.000Z");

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

function latestVisit(
  changes: Partial<LoyaltyQualifyingVisit> = {},
): LoyaltyQualifyingVisit {
  return createVisit({
    id: 2,
    saleId: 101,

    visitedAt: latestVisitAt,
    qualifiedAt: latestVisitAt,

    createdAt: latestVisitAt,
    updatedAt: latestVisitAt,

    ...changes,
  });
}

type MockStamp = {
  id: number;
  memberId: number;

  status: "AVAILABLE" | "CONSUMED" | "EXPIRED" | "REVERSED";

  earnedAt: Date;
};

function createStamp(changes: Partial<MockStamp> = {}): MockStamp {
  return {
    id: 1,
    memberId: 1,
    status: "AVAILABLE",

    earnedAt: olderVisitAt,

    ...changes,
  };
}

type MockOptions = {
  member?: LoyaltyMember | null;

  visits?: LoyaltyQualifyingVisit[];
  stamps?: MockStamp[];

  failRead?: string;
  failUpdate?: boolean;
  updateConflict?: boolean;

  missingMemberAfterUpdate?: boolean;

  incorrectMemberAfterUpdate?: Partial<LoyaltyMember>;
};

function sameTimestamp(first: Date | null, second: Date | null): boolean {
  return (first?.getTime() ?? null) === (second?.getTime() ?? null);
}

function createMockTransaction(options: MockOptions = {}) {
  let member = structuredClone(
    options.member === undefined ? createMember() : options.member,
  );

  const visits = structuredClone(
    options.visits ?? [createVisit(), latestVisit()],
  );

  const stamps = structuredClone(options.stamps ?? []);

  const calls: string[] = [];

  let memberUpdated = false;

  function recordRead(name: string) {
    calls.push(name);

    if (options.failRead === name) {
      throw new Error(`Simulated read failure: ${name}`);
    }
  }

  const tx = {
    loyaltyMember: {
      findUnique: async (args: {
        where: {
          id: number;
        };
      }) => {
        recordRead(memberUpdated ? "RELOAD_MEMBER" : "FIND_MEMBER");

        if (!member || args.where.id !== member.id) {
          return null;
        }

        if (memberUpdated && options.missingMemberAfterUpdate) {
          return null;
        }

        return structuredClone({
          ...member,

          ...(memberUpdated ? options.incorrectMemberAfterUpdate : {}),
        });
      },

      updateMany: async (args: {
        where: {
          id: number;
          customerId: number;
          status: string;
          lastQualifyingVisitAt: Date | null;
        };

        data: {
          lastQualifyingVisitAt: Date | null;
        };
      }) => {
        calls.push("UPDATE_MEMBER");

        if (options.failUpdate) {
          throw new Error("Simulated membership update failure");
        }

        if (options.updateConflict) {
          return { count: 0 };
        }

        if (
          !member ||
          member.id !== args.where.id ||
          member.customerId !== args.where.customerId ||
          member.status !== args.where.status ||
          !sameTimestamp(
            member.lastQualifyingVisitAt,
            args.where.lastQualifyingVisitAt,
          )
        ) {
          return { count: 0 };
        }

        member = {
          ...member,

          lastQualifyingVisitAt: args.data.lastQualifyingVisitAt,

          updatedAt: now,
        };

        memberUpdated = true;

        return { count: 1 };
      },
    },

    loyaltyQualifyingVisit: {
      findFirst: async (args: {
        where: {
          memberId: number;
          status: string;
        };

        orderBy: unknown;
      }) => {
        recordRead("FIND_LATEST_VISIT");

        assert.deepEqual(args.orderBy, [{ visitedAt: "desc" }, { id: "desc" }]);

        const matching = visits
          .filter(
            (visit) =>
              visit.memberId === args.where.memberId &&
              visit.status === args.where.status,
          )
          .sort(
            (a, b) =>
              b.visitedAt.getTime() - a.visitedAt.getTime() || b.id - a.id,
          );

        return structuredClone(matching[0] ?? null);
      },
    },

    loyaltyStamp: {
      count: async (args: {
        where: {
          memberId: number;
          status: string;

          earnedAt?: {
            gt: Date;
          };
        };
      }) => {
        recordRead("COUNT_STAMPS");

        return stamps.filter(
          (stamp) =>
            stamp.memberId === args.where.memberId &&
            stamp.status === args.where.status &&
            (args.where.earnedAt === undefined ||
              stamp.earnedAt > args.where.earnedAt.gt),
        ).length;
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    visits,
    stamps,

    snapshot: () => structuredClone(member),
  };
}

function recalculate(
  tx: Prisma.TransactionClient,
  memberId = 1,
  processingTime = now,
) {
  return recalculateLoyaltyMemberActivity(tx, {
    memberId,
    now: processingTime,
  });
}

// Membership activity recalculation.

test("preserves activity when the latest qualifying visit is unchanged", async () => {
  const db = createMockTransaction();

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UNCHANGED");
  assert.equal(result.activityUpdated, false);

  assert.deepEqual(result.lastQualifyingVisitAt, latestVisitAt);

  assert.ok(!db.calls.includes("UPDATE_MEMBER"));
});

test("moves activity backward when the latest visit is reversed", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit(),

      latestVisit({
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UPDATED");
  assert.equal(result.activityUpdated, true);

  assert.deepEqual(result.previousLastQualifyingVisitAt, latestVisitAt);

  assert.deepEqual(result.lastQualifyingVisitAt, olderVisitAt);

  assert.deepEqual(db.snapshot()?.lastQualifyingVisitAt, olderVisitAt);
});

test("reversing an older visit does not change current activity", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),

      latestVisit(),
    ],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UNCHANGED");
  assert.ok(!db.calls.includes("UPDATE_MEMBER"));
});

test("clears activity when all qualifying visits are reversed", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),
    ],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UPDATED");

  assert.equal(result.lastQualifyingVisitAt, null);

  assert.equal(result.latestQualifyingVisit, null);

  assert.equal(db.snapshot()?.lastQualifyingVisitAt, null);
});

test("preserves null activity for members without qualifying purchases", async () => {
  const db = createMockTransaction({
    member: createMember({
      lastQualifyingVisitAt: null,
    }),

    visits: [],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UNCHANGED");
  assert.equal(result.lastQualifyingVisitAt, null);

  assert.ok(!db.calls.includes("UPDATE_MEMBER"));
});

test("repairs missing activity when qualifying history exists", async () => {
  const db = createMockTransaction({
    member: createMember({
      lastQualifyingVisitAt: null,
    }),
  });

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UPDATED");

  assert.deepEqual(result.lastQualifyingVisitAt, latestVisitAt);
});

test("repairs outdated activity from a newer qualifying visit", async () => {
  const db = createMockTransaction({
    member: createMember({
      lastQualifyingVisitAt: olderVisitAt,
    }),
  });

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UPDATED");

  assert.deepEqual(result.lastQualifyingVisitAt, latestVisitAt);
});

test("never uses the refund processing timestamp as qualifying activity", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
  });

  const result = await recalculate(db.tx);

  assert.deepEqual(result.lastQualifyingVisitAt, olderVisitAt);

  assert.notEqual(result.lastQualifyingVisitAt?.getTime(), now.getTime());
});

// Same-day and historical activity.

test("includes qualifying visits that did not award stamps", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        stampAwarded: false,
      }),
    ],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UPDATED");

  assert.equal(result.latestQualifyingVisit?.stampAwarded, false);

  assert.deepEqual(result.lastQualifyingVisitAt, olderVisitAt);
});

test("preserves a valid same-day purchase after the stamped purchase is reversed", async () => {
  const sameDayVisitAt = new Date("2026-11-20T21:00:00.000Z");

  const db = createMockTransaction({
    visits: [
      latestVisit({
        status: "REVERSED",
        reversedAt: now,
        reversalReason: "Full refund",
      }),

      latestVisit({
        id: 3,
        saleId: 102,

        visitedAt: sameDayVisitAt,
        qualifiedAt: sameDayVisitAt,

        stampAwarded: false,
      }),
    ],
  });

  const result = await recalculate(db.tx);

  assert.deepEqual(result.lastQualifyingVisitAt, sameDayVisitAt);
});

test("includes historical qualifying activity", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        source: "HISTORICAL_IMPORT",
      }),
    ],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.latestQualifyingVisit?.source, "HISTORICAL_IMPORT");

  assert.deepEqual(result.lastQualifyingVisitAt, olderVisitAt);
});

test("does not use another member's qualifying history", async () => {
  const db = createMockTransaction({
    visits: [
      createVisit({
        memberId: 2,
      }),
    ],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.lastQualifyingVisitAt, null);
});

// Available stamp consistency.

test("preserves available stamps supported by remaining activity", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [createStamp()],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UPDATED");

  assert.equal(db.stamps[0].status, "AVAILABLE");
});

test("rejects available stamps when no qualifying activity remains", async () => {
  const db = createMockTransaction({
    visits: [],

    stamps: [createStamp()],
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_MISSING_QUALIFYING_ACTIVITY/,
  );

  assert.ok(!db.calls.includes("UPDATE_MEMBER"));
});

test("rejects available stamps newer than remaining qualifying activity", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        earnedAt: latestVisitAt,
      }),
    ],
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_INCONSISTENT_AVAILABLE_STAMP_ACTIVITY/,
  );

  assert.ok(!db.calls.includes("UPDATE_MEMBER"));
});

test("allows available stamps earned at the latest qualifying timestamp", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    stamps: [
      createStamp({
        earnedAt: olderVisitAt,
      }),
    ],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UPDATED");
});

test("does not treat consumed stamps as available balance", async () => {
  const db = createMockTransaction({
    visits: [],

    stamps: [
      createStamp({
        status: "CONSUMED",
      }),
    ],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.lastQualifyingVisitAt, null);

  assert.equal(db.stamps[0].status, "CONSUMED");
});

test("preserves expired and reversed stamps", async () => {
  const db = createMockTransaction({
    visits: [],

    stamps: [
      createStamp({
        status: "EXPIRED",
      }),

      createStamp({
        id: 2,
        status: "REVERSED",
      }),
    ],
  });

  const before = structuredClone(db.stamps);

  const result = await recalculate(db.tx);

  assert.equal(result.lastQualifyingVisitAt, null);

  assert.deepEqual(db.stamps, before);
});

test("ignores available stamps belonging to another member", async () => {
  const db = createMockTransaction({
    visits: [],

    stamps: [
      createStamp({
        memberId: 2,
      }),
    ],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.lastQualifyingVisitAt, null);
});

test("validates available balance even when membership activity is unchanged", async () => {
  const db = createMockTransaction({
    stamps: [
      createStamp({
        earnedAt: now,
      }),
    ],
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_INCONSISTENT_AVAILABLE_STAMP_ACTIVITY/,
  );

  assert.ok(!db.calls.includes("UPDATE_MEMBER"));
});

// Membership integrity.

test("supports historical activity correction for suspended memberships", async () => {
  const db = createMockTransaction({
    member: createMember({
      status: "SUSPENDED",
      suspendedAt: now,
      suspensionReason: "Administrative review",
    }),

    visits: [createVisit()],
  });

  const result = await recalculate(db.tx);

  assert.equal(result.status, "UPDATED");
  assert.equal(result.member.status, "SUSPENDED");

  assert.deepEqual(result.lastQualifyingVisitAt, olderVisitAt);

  assert.equal(result.member.suspensionReason, "Administrative review");
});

test("preserves all other membership information", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
  });

  const before = db.snapshot();

  await recalculate(db.tx);

  assert.deepEqual(db.snapshot(), {
    ...before,

    lastQualifyingVisitAt: olderVisitAt,
    updatedAt: now,
  });
});

test("rejects missing memberships", async () => {
  const db = createMockTransaction({
    member: null,
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_ACTIVITY_MEMBER_NOT_FOUND/,
  );
});

test("rejects invalid underlying customer identifiers", async () => {
  const db = createMockTransaction({
    member: createMember({
      customerId: 0,
    }),
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_ACTIVITY_MEMBER_MISMATCH/,
  );
});

test("rejects future stored membership activity", async () => {
  const db = createMockTransaction({
    member: createMember({
      lastQualifyingVisitAt: new Date("2026-11-26T15:00:00.000Z"),
    }),
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_INVALID_LAST_QUALIFYING_VISIT/,
  );
});

test("rejects invalid stored membership activity timestamps", async () => {
  const db = createMockTransaction({
    member: createMember({
      lastQualifyingVisitAt: new Date("invalid"),
    }),
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_INVALID_LAST_QUALIFYING_VISIT/,
  );
});

// Input validation.

test("rejects invalid membership identifiers before querying", async () => {
  const db = createMockTransaction();

  for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    await assert.rejects(
      () => recalculate(db.tx, id),
      /LOYALTY_INVALID_ACTIVITY_MEMBER_ID/,
    );
  }

  assert.equal(db.calls.length, 0);
});

test("rejects invalid processing timestamps before querying", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () => recalculate(db.tx, 1, new Date("invalid")),
    /LOYALTY_INVALID_ACTIVITY_TIMESTAMP/,
  );

  assert.equal(db.calls.length, 0);
});

// Persistence and failure propagation.

test("validates stamp consistency before updating membership", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
  });

  await recalculate(db.tx);

  assert.ok(
    db.calls.indexOf("FIND_LATEST_VISIT") < db.calls.indexOf("UPDATE_MEMBER"),
  );

  assert.ok(
    db.calls.indexOf("COUNT_STAMPS") < db.calls.indexOf("UPDATE_MEMBER"),
  );
});

test("reloads and verifies membership after updating activity", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
  });

  await recalculate(db.tx);

  assert.ok(
    db.calls.indexOf("UPDATE_MEMBER") < db.calls.indexOf("RELOAD_MEMBER"),
  );
});

test("rejects membership update conflicts", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
    updateConflict: true,
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_MEMBER_ACTIVITY_CONFLICT/,
  );
});

test("propagates membership update failures", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
    failUpdate: true,
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /Simulated membership update failure/,
  );
});

test("rejects missing membership after updating activity", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
    missingMemberAfterUpdate: true,
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_MEMBER_NOT_FOUND_AFTER_UPDATE/,
  );
});

test("rejects incorrect persisted activity timestamps", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    incorrectMemberAfterUpdate: {
      lastQualifyingVisitAt: latestVisitAt,
    },
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_MEMBER_ACTIVITY_UPDATE_MISMATCH/,
  );
});

test("rejects unexpected membership ownership changes", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    incorrectMemberAfterUpdate: {
      customerId: 20,
    },
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_MEMBER_ACTIVITY_UPDATE_MISMATCH/,
  );
});

test("rejects unexpected membership status changes", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],

    incorrectMemberAfterUpdate: {
      status: "SUSPENDED",
    },
  });

  await assert.rejects(
    () => recalculate(db.tx),
    /LOYALTY_MEMBER_ACTIVITY_UPDATE_MISMATCH/,
  );
});

test("propagates all required database read failures", async () => {
  for (const name of [
    "FIND_MEMBER",
    "FIND_LATEST_VISIT",
    "COUNT_STAMPS",
    "RELOAD_MEMBER",
  ]) {
    const db = createMockTransaction({
      visits: [createVisit()],
      failRead: name,
    });

    await assert.rejects(
      () => recalculate(db.tx),
      new RegExp(`Simulated read failure: ${name}`),
    );
  }
});

// Idempotency and immutability.

test("repeated recalculation does not update membership twice", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
  });

  const first = await recalculate(db.tx);
  const second = await recalculate(db.tx);

  assert.equal(first.status, "UPDATED");
  assert.equal(second.status, "UNCHANGED");

  assert.equal(db.calls.filter((call) => call === "UPDATE_MEMBER").length, 1);
});

test("repeated unchanged recalculation performs no membership writes", async () => {
  const db = createMockTransaction();

  await recalculate(db.tx);
  await recalculate(db.tx);

  assert.ok(!db.calls.includes("UPDATE_MEMBER"));
});

test("does not modify original qualifying visits or stamps", async () => {
  const db = createMockTransaction({
    visits: [createVisit()],
    stamps: [createStamp()],
  });

  const before = structuredClone({
    visits: db.visits,
    stamps: db.stamps,
  });

  await recalculate(db.tx);

  assert.deepEqual(
    {
      visits: db.visits,
      stamps: db.stamps,
    },
    before,
  );
});

test("does not mutate the supplied recalculation input", async () => {
  const db = createMockTransaction();

  const input = {
    memberId: 1,
    now: new Date(now),
  };

  const before = structuredClone(input);

  await recalculateLoyaltyMemberActivity(db.tx, input);

  assert.deepEqual(input, before);
});
