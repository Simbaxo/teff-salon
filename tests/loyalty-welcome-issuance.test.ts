import assert from "node:assert/strict";
import { test } from "node:test";

import {
  Prisma,
  type LoyaltyReward,
  type LoyaltyAuditLog,
} from "../src/generated/prisma/client";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  issueLoyaltyWelcomeReward,
  type LoyaltyWelcomeIssuanceInput,
} from "../src/lib/loyalty/welcome-issuance";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
} from "../src/lib/loyalty/types";

const launchedAt = new Date("2026-11-01T15:00:00.000Z");

const now = new Date("2026-11-25T15:00:00.000Z");

const program: LoyaltyProgramConfig = {
  id: LOYALTY_PROGRAM_ID,
  ...LOYALTY_DEFAULTS,
  status: "ACTIVE",
  launchedAt,
  pausedAt: null,
  createdAt: launchedAt,
  updatedAt: now,
};

const member: LoyaltyMemberRecord = {
  id: 1,
  customerId: 10,
  status: "ACTIVE",
  verifiedPhone: "+573001234567",
  phoneVerifiedAt: now,
  enrolledAt: now,
  enrollmentSource: null,
  enrollmentSourceConsentVersion: null,
  enrollmentSourceConsentAt: null,
  lastQualifyingVisitAt: null,
  termsAcceptedAt: now,
  termsVersion: "1.0",
  privacyPolicyAcceptedAt: now,
  privacyPolicyVersion: "1.0",
  whatsappConsent: false,
  whatsappConsentUpdatedAt: null,
  appointmentWhatsappPreferencePhone: null,
  appointmentWhatsappConsentAt: null,
  suspendedAt: null,
  suspensionReason: null,
  createdAt: now,
  updatedAt: now,
};

function existingWelcome(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
  return {
    id: 100,
    memberId: 1,
    type: "WELCOME",
    status: "AVAILABLE",

    discountPercent: 10,
    maximumDiscount: 20000,
    minimumPurchase: 60000,
    protectTechnicianCommissions: false,

    programVersion: 1,
    requiredStamps: 0,

    earnedAt: now,
    issuedAt: now,
    expiresAt: new Date("2026-12-25T15:00:00.000Z"),
    validityDays: 30,

    redeemedAt: null,
    expiredAt: null,
    revokedAt: null,
    reason: null,

    idempotencyKey: "loyalty-welcome:1",

    createdAt: now,
    updatedAt: now,

    ...changes,
  };
}

type MockOptions = {
  rewards?: LoyaltyReward[];
  failRewardRead?: boolean;
  failRewardWrite?: boolean;
  failAuditWrite?: boolean;
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const rewards = (options.rewards ?? []).map((reward) => ({ ...reward }));

  const audits: LoyaltyAuditLog[] = [];

  const tx = {
    loyaltyReviewCase: {
      findMany: async () => [],
    },

    loyaltyReward: {
      findMany: async (args: {
        where: {
          memberId: number;
          type: string;
        };
        take: number;
      }) => {
        calls.push("FIND_WELCOME");

        if (options.failRewardRead) {
          throw new Error("Simulated reward read failure");
        }

        return rewards
          .filter(
            (reward) =>
              reward.memberId === args.where.memberId &&
              reward.type === args.where.type,
          )
          .sort((a, b) => a.id - b.id)
          .slice(0, args.take);
      },

      findUnique: async (args: {
        where: {
          idempotencyKey: string;
        };
      }) => {
        calls.push("FIND_REWARD");

        if (options.failRewardRead) {
          throw new Error("Simulated reward read failure");
        }

        return (
          rewards.find(
            (reward) => reward.idempotencyKey === args.where.idempotencyKey,
          ) ?? null
        );
      },

      create: async (args: {
        data: Omit<
          LoyaltyReward,
          | "id"
          | "redeemedAt"
          | "expiredAt"
          | "revokedAt"
          | "reason"
          | "createdAt"
          | "updatedAt"
        >;
      }) => {
        calls.push("CREATE_REWARD");

        if (options.failRewardWrite) {
          throw new Error("Simulated reward write failure");
        }

        const reward: LoyaltyReward = {
          ...args.data,

          id: Math.max(0, ...rewards.map((item) => item.id)) + 1,

          redeemedAt: null,
          expiredAt: null,
          revokedAt: null,
          reason: null,

          createdAt: now,
          updatedAt: now,
        };

        rewards.push(reward);

        return reward;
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
        calls.push("CREATE_AUDIT");

        if (options.failAuditWrite) {
          throw new Error("Simulated audit write failure");
        }

        const audit = {
          ...args.data,

          previousState:
            args.data.previousState === Prisma.DbNull
              ? null
              : args.data.previousState,

          newState:
            args.data.newState === Prisma.DbNull ? null : args.data.newState,

          metadata:
            args.data.metadata === Prisma.DbNull ? null : args.data.metadata,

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
    rewards,
    audits,
  };
}

function issue(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyWelcomeIssuanceInput> = {},
) {
  return issueLoyaltyWelcomeReward(tx, {
    program,
    member,
    isNewCustomer: true,
    now,
    actorUserId: 1,
    ...changes,
  });
}

test("issues a welcome reward to a genuinely new customer", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx);

  assert.equal(result.status, "ISSUED");
  assert.equal(result.reason, null);
  assert.equal(result.memberId, 1);
  assert.equal(result.reward?.type, "WELCOME");
  assert.equal(result.reward?.status, "AVAILABLE");

  assert.equal(db.rewards.length, 1);
  assert.equal(db.audits.length, 1);
});

test("preserves the approved welcome financial terms", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx);

  assert.equal(result.reward?.discountPercent, 10);
  assert.equal(result.reward?.maximumDiscount, 20000);
  assert.equal(result.reward?.minimumPurchase, 60000);
  assert.equal(result.reward?.protectTechnicianCommissions, false);

  assert.equal(result.reward?.validityDays, 30);
});

test("welcome rewards do not require or consume stamps", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx);

  assert.equal(result.reward?.requiredStamps, 0);

  assert.deepEqual(db.calls, [
    "FIND_WELCOME",
    "FIND_REWARD",
    "FIND_WELCOME",
    "CREATE_REWARD",
    "FIND_AUDIT",
    "CREATE_AUDIT",
  ]);
});

test("calculates expiration from membership enrollment", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx);

  assert.equal(
    result.reward?.expiresAt.toISOString(),
    "2026-12-25T15:00:00.000Z",
  );

  assert.equal(result.reward?.earnedAt.getTime(), member.enrolledAt.getTime());
});

test("delayed issuance does not extend welcome validity", async () => {
  const db = createMockTransaction();

  const later = new Date("2026-11-30T15:00:00.000Z");

  const result = await issue(db.tx, {
    now: later,
  });

  assert.equal(result.status, "ISSUED");

  assert.equal(result.reward?.issuedAt.getTime(), later.getTime());

  assert.equal(
    result.reward?.expiresAt.toISOString(),
    "2026-12-25T15:00:00.000Z",
  );
});

test("generates a lifetime welcome idempotency key", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx);

  assert.equal(result.reward?.idempotencyKey, "loyalty-welcome:1");
});

test("creates an immutable reward issuance audit", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx);

  assert.equal(db.audits.length, 1);
  assert.equal(db.audits[0].action, "REWARD_ISSUED");
  assert.equal(db.audits[0].memberId, member.id);
  assert.equal(db.audits[0].actorUserId, 1);
  assert.equal(db.audits[0].entityType, "LoyaltyReward");

  assert.equal(db.audits[0].entityId, result.reward?.id);

  assert.equal(
    db.audits[0].idempotencyKey,
    `loyalty-audit:reward-issued:${result.reward?.id}`,
  );
});

test("supports automatic issuance without a staff actor", async () => {
  const db = createMockTransaction();

  await issue(db.tx, {
    actorUserId: null,
  });

  assert.equal(db.audits[0].actorUserId, null);
});

test("does not issue duplicate welcome rewards", async () => {
  const db = createMockTransaction();

  const first = await issue(db.tx);
  const second = await issue(db.tx);

  assert.equal(first.status, "ISSUED");
  assert.equal(second.status, "ALREADY_ISSUED");

  assert.equal(second.reason, "WELCOME_REWARD_ALREADY_ISSUED");

  assert.equal(first.reward?.id, second.reward?.id);
  assert.equal(db.rewards.length, 1);
  assert.equal(db.audits.length, 1);
});

test("preserves previous welcome rewards in every lifecycle status", async () => {
  for (const status of [
    "AVAILABLE",
    "REDEEMED",
    "EXPIRED",
    "REVOKED",
  ] as const) {
    const db = createMockTransaction({
      rewards: [
        existingWelcome({
          status,
          redeemedAt: status === "REDEEMED" ? now : null,
          expiredAt:
            status === "EXPIRED" ? new Date("2026-12-25T15:00:00.000Z") : null,
          revokedAt: status === "REVOKED" ? now : null,
        }),
      ],
    });

    const result = await issue(db.tx, {
      now: new Date("2027-01-01T15:00:00.000Z"),
    });

    assert.equal(result.status, "ALREADY_ISSUED");
    assert.equal(result.reward?.status, status);
    assert.equal(db.rewards.length, 1);
    assert.equal(db.audits.length, 0);
  }
});

test("preserves original welcome terms after configuration changes", async () => {
  const db = createMockTransaction();

  const first = await issue(db.tx);

  const retry = await issue(db.tx, {
    program: {
      ...program,
      version: 2,
      welcomeDiscountPercent: 15,
      welcomeMaximumDiscount: 30000,
    },
  });

  assert.equal(retry.status, "ALREADY_ISSUED");
  assert.equal(retry.reward?.id, first.reward?.id);
  assert.equal(retry.reward?.discountPercent, 10);
  assert.equal(retry.reward?.maximumDiscount, 20000);
  assert.equal(retry.reward?.programVersion, 1);
});

test("uses current program settings for new welcome rewards", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    program: {
      ...program,
      version: 2,
      welcomeDiscountPercent: 15,
      welcomeMaximumDiscount: 25000,
      welcomeValidityDays: 45,
    },
  });

  assert.equal(result.status, "ISSUED");
  assert.equal(result.reward?.discountPercent, 15);
  assert.equal(result.reward?.maximumDiscount, 25000);
  assert.equal(result.reward?.validityDays, 45);
  assert.equal(result.reward?.programVersion, 2);

  assert.equal(
    result.reward?.expiresAt.toISOString(),
    "2027-01-09T15:00:00.000Z",
  );
});

test("rejects existing customers without a welcome reward", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    isNewCustomer: false,
  });

  assert.equal(result.status, "SKIPPED");

  assert.equal(result.reason, "WELCOME_REWARD_NOT_ELIGIBLE");

  assert.equal(db.rewards.length, 0);
  assert.equal(db.audits.length, 0);
});

test("does not issue new rewards when welcome promotions are disabled", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    program: {
      ...program,
      welcomeDiscountEnabled: false,
    },
  });

  assert.equal(result.status, "SKIPPED");

  assert.equal(result.reason, "WELCOME_REWARD_NOT_ELIGIBLE");

  assert.equal(db.rewards.length, 0);
});

test("preserves existing welcome rewards when new issuance is disabled", async () => {
  const db = createMockTransaction({
    rewards: [existingWelcome()],
  });

  const result = await issue(db.tx, {
    program: {
      ...program,
      welcomeDiscountEnabled: false,
    },
  });

  assert.equal(result.status, "ALREADY_ISSUED");
  assert.equal(result.reward?.id, 100);
  assert.equal(db.rewards.length, 1);
});

test("does not issue welcome rewards in DRAFT mode", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    program: {
      ...program,
      status: "DRAFT",
      launchedAt: null,
    },
  });

  assert.equal(result.status, "SKIPPED");
  assert.equal(result.reason, "PROGRAM_INACTIVE");
  assert.deepEqual(db.calls, []);
});

test("does not issue welcome rewards in PAUSED mode", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    program: {
      ...program,
      status: "PAUSED",
      pausedAt: now,
    },
  });

  assert.equal(result.status, "SKIPPED");
  assert.equal(result.reason, "PROGRAM_PAUSED");
  assert.deepEqual(db.calls, []);
});

test("rejects suspended memberships", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      status: "SUSPENDED",
    },
  });

  assert.equal(result.status, "SKIPPED");
  assert.equal(result.reason, "MEMBER_SUSPENDED");
  assert.deepEqual(db.calls, []);
});

test("requires verified phone ownership", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      verifiedPhone: null,
    },
  });

  assert.equal(result.reason, "PHONE_NOT_VERIFIED");
  assert.deepEqual(db.calls, []);
});

test("rejects future phone verification timestamps", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      phoneVerifiedAt: new Date("2027-01-01"),
    },
  });

  assert.equal(result.reason, "PHONE_NOT_VERIFIED");
  assert.deepEqual(db.calls, []);
});

test("requires acceptance of program terms", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      termsAcceptedAt: null,
    },
  });

  assert.equal(result.reason, "CONSENT_REQUIRED");
  assert.deepEqual(db.calls, []);
});

test("requires acceptance of the privacy policy", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      privacyPolicyAcceptedAt: null,
    },
  });

  assert.equal(result.reason, "CONSENT_REQUIRED");
  assert.deepEqual(db.calls, []);
});

test("does not require optional WhatsApp consent", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      whatsappConsent: false,
    },
  });

  assert.equal(result.status, "ISSUED");
});

test("rejects enrollment before the official program launch", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      enrolledAt: new Date("2026-10-31T15:00:00.000Z"),
    },
  });

  assert.equal(result.status, "SKIPPED");

  assert.equal(result.reason, "WELCOME_REWARD_NOT_ELIGIBLE");

  assert.equal(db.rewards.length, 0);
});

test("accepts enrollment at the exact program launch timestamp", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      enrolledAt: launchedAt,
    },
  });

  assert.equal(result.status, "ISSUED");
});

test("rejects future enrollment timestamps", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    member: {
      ...member,
      enrolledAt: new Date("2027-01-01"),
    },
  });

  assert.equal(result.reason, "CUSTOMER_NOT_ELIGIBLE");
  assert.deepEqual(db.calls, []);
});

test("rejects welcome issuance at the expiration deadline", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    now: new Date("2026-12-25T15:00:00.000Z"),
  });

  assert.equal(result.status, "SKIPPED");
  assert.equal(result.reason, "REWARD_EXPIRED");
  assert.equal(db.rewards.length, 0);
});

test("accepts welcome issuance immediately before expiration", async () => {
  const db = createMockTransaction();

  const result = await issue(db.tx, {
    now: new Date("2026-12-25T14:59:59.999Z"),
  });

  assert.equal(result.status, "ISSUED");

  assert.equal(
    result.reward?.expiresAt.toISOString(),
    "2026-12-25T15:00:00.000Z",
  );
});

test("rejects invalid program configuration", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        program: {
          ...program,
          welcomeDiscountPercent: 101,
        },
      }),
    /LOYALTY_INVALID_PROGRAM_CONFIGURATION/,
  );

  assert.deepEqual(db.calls, []);
});

test("rejects missing launch timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        program: {
          ...program,
          launchedAt: null,
        },
      }),
    /LOYALTY_INVALID_PROGRAM_LIFECYCLE/,
  );

  assert.deepEqual(db.calls, []);
});

test("rejects invalid member identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        member: {
          ...member,
          id: 0,
        },
      }),
    /LOYALTY_INVALID_MEMBER_ID/,
  );

  assert.deepEqual(db.calls, []);
});

test("rejects invalid issuance timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_ISSUANCE_TIMESTAMP/,
  );

  assert.deepEqual(db.calls, []);
});

test("rejects invalid staff actor identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        actorUserId: 0,
      }),
    /LOYALTY_INVALID_ACTOR_ID/,
  );

  assert.deepEqual(db.calls, []);
});

test("rejects invalid new customer flags", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      issue(db.tx, {
        isNewCustomer: "true" as unknown as boolean,
      }),
    /LOYALTY_INVALID_NEW_CUSTOMER_FLAG/,
  );

  assert.deepEqual(db.calls, []);
});

test("does not confuse another member's reward with the current membership", async () => {
  const db = createMockTransaction({
    rewards: [
      existingWelcome({
        memberId: 2,
        idempotencyKey: "loyalty-welcome:2",
      }),
    ],
  });

  const result = await issue(db.tx);

  assert.equal(result.status, "ISSUED");
  assert.equal(result.reward?.memberId, 1);
  assert.equal(db.rewards.length, 2);
});

test("rejects inconsistent duplicate lifetime welcome rewards", async () => {
  const db = createMockTransaction({
    rewards: [
      existingWelcome(),
      existingWelcome({
        id: 101,
        idempotencyKey: "legacy-welcome:1",
      }),
    ],
  });

  await assert.rejects(() => issue(db.tx), /LOYALTY_DUPLICATE_WELCOME_REWARDS/);
});

test("propagates reward database read failures", async () => {
  const db = createMockTransaction({
    failRewardRead: true,
  });

  await assert.rejects(() => issue(db.tx), /Simulated reward read failure/);

  assert.equal(db.rewards.length, 0);
});

test("propagates reward database write failures", async () => {
  const db = createMockTransaction({
    failRewardWrite: true,
  });

  await assert.rejects(() => issue(db.tx), /Simulated reward write failure/);

  assert.equal(db.rewards.length, 0);
  assert.equal(db.audits.length, 0);
});

test("propagates audit failures to the surrounding transaction", async () => {
  const db = createMockTransaction({
    failAuditWrite: true,
  });

  await assert.rejects(() => issue(db.tx), /Simulated audit write failure/);

  // The mock does not implement transaction rollback.
  // PostgreSQL must roll back the reward creation.
  assert.equal(db.audits.length, 0);
});

test("creates the reward before writing its audit record", async () => {
  const db = createMockTransaction();

  await issue(db.tx);

  assert.ok(
    db.calls.indexOf("CREATE_REWARD") < db.calls.indexOf("CREATE_AUDIT"),
  );
});

test("does not mutate the supplied membership or configuration", async () => {
  const original = JSON.stringify({
    member,
    program,
  });

  const db = createMockTransaction();

  await issue(db.tx);

  assert.equal(
    JSON.stringify({
      member,
      program,
    }),
    original,
  );
});
