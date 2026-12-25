import assert from "node:assert/strict";

import { createMilestoneHistoryFixtures } from "./helpers/loyalty-milestone-history";
import { test } from "node:test";

import type {
  Prisma,
  LoyaltyReward,
  LoyaltyRedemption,
} from "../src/generated/prisma/client";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  loadLoyaltyRedemptionEligibility,
  type LoyaltyRedemptionEligibilityServiceInput,
} from "../src/lib/loyalty/redemption-eligibility";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
  LoyaltyFailureReason,
} from "../src/lib/loyalty/types";

const enrolledAt = new Date("2026-11-01T15:00:00.000Z");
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

function milestone(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
  return {
    id: 100,
    memberId: 1,
    type: "VISIT_MILESTONE",
    status: "AVAILABLE",

    discountPercent: 20,
    maximumDiscount: 40000,
    minimumPurchase: 60000,
    protectTechnicianCommissions: true,

    programVersion: 1,
    requiredStamps: 5,

    earnedAt: new Date("2026-11-10T15:00:00.000Z"),
    issuedAt: new Date("2026-11-10T15:00:00.000Z"),
    expiresAt: new Date("2027-01-09T15:00:00.000Z"),
    validityDays: 60,

    redeemedAt: null,
    expiredAt: null,
    revokedAt: null,
    reason: null,

    idempotencyKey: "loyalty-milestone:1:1-2-3-4-5",

    createdAt: now,
    updatedAt: now,

    ...changes,
  };
}

function welcome(changes: Partial<LoyaltyReward> = {}): LoyaltyReward {
  return milestone({
    id: 101,
    type: "WELCOME",
    discountPercent: 10,
    maximumDiscount: 20000,
    protectTechnicianCommissions: false,
    requiredStamps: 0,
    earnedAt: enrolledAt,
    issuedAt: enrolledAt,
    expiresAt: new Date("2026-12-01T15:00:00.000Z"),
    validityDays: 30,
    idempotencyKey: "loyalty-welcome:1",
    ...changes,
  });
}

function redemption(
  changes: Partial<LoyaltyRedemption> = {},
): LoyaltyRedemption {
  return {
    id: 1,
    memberId: 1,
    rewardId: 100,
    saleId: 500,
    status: "COMPLETED",
    redemptionDate: "2026-11-25",

    eligibleSubtotal: 100000,
    discountPercent: 20,
    maximumDiscount: 40000,
    minimumPurchase: 60000,
    discountAmount: 20000,
    finalEligibleAmount: 80000,
    protectedCommissionBaseAmount: 20000,

    programVersion: 1,
    rewardExpiresAt: new Date("2027-01-09T15:00:00.000Z"),

    recordedByUserId: 1,
    redeemedAt: now,

    reversedAt: null,
    reversalReason: null,
    reviewReason: null,

    idempotencyKey: "loyalty-redemption:checkout:500",

    createdAt: now,
    updatedAt: now,

    ...changes,
  };
}

type CustomerReference = {
  customerId: number;
  customer: {
    name: string;
  };
};

type MockSale = {
  id: number;
  saleAppointments: {
    appointment: CustomerReference;
  }[];
  lineItems: {
    appointment: CustomerReference | null;
  }[];
};

function appointment(customerId = 10): CustomerReference {
  return {
    customerId,
    customer: {
      name: `Customer ${customerId}`,
    },
  };
}

function previousSale(changes: Partial<MockSale> = {}): MockSale {
  return {
    id: 400,
    saleAppointments: [
      {
        appointment: appointment(),
      },
    ],
    lineItems: [
      {
        appointment: appointment(),
      },
    ],
    ...changes,
  };
}

function ambiguousSale(): MockSale {
  return previousSale({
    saleAppointments: [
      { appointment: appointment(10) },
      { appointment: appointment(20) },
    ],
    lineItems: [
      {
        appointment: null,
      },
    ],
  });
}

type MockOptions = {
  rewards?: LoyaltyReward[];
  redemptions?: LoyaltyRedemption[];
  sales?: MockSale[];
  failRead?: string;
  pendingRefund?: boolean;
};

type RedemptionFilter = {
  memberId?: number;
  rewardId?: number;
  redemptionDate?: string;
  status?: {
    in: string[];
  };
};

function createMockTransaction(options: MockOptions = {}) {
  const calls: string[] = [];

  const rewards = structuredClone(options.rewards ?? [milestone()]);

  const redemptions = structuredClone(options.redemptions ?? []);

  const sales = structuredClone(options.sales ?? []);

  function recordCall(name: string) {
    calls.push(name);

    if (options.failRead === name) {
      throw new Error(`Simulated failure: ${name}`);
    }
  }

  const history = createMilestoneHistoryFixtures(
    rewards.filter((reward) => reward.status === "AVAILABLE"),
  );

  const tx = {
    saleRefund: {
      findFirst: async () => {
        recordCall("FIND_PENDING_REFUND");
        return options.pendingRefund ? { id: 1 } : null;
      },
    },
    loyaltyStamp: {
      findMany: async (args: {
        where: {
          rewardId: number;
        };
      }) => {
        recordCall("FIND_MILESTONE_STAMPS");

        return structuredClone(
          history.stamps.filter(
            (stamp) => stamp.rewardId === args.where.rewardId,
          ),
        );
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
        recordCall("FIND_MILESTONE_VISIT");

        const identity = args.where.memberId_saleId;

        return structuredClone(
          history.visits.find(
            (visit) =>
              visit.memberId === identity.memberId &&
              visit.saleId === identity.saleId,
          ) ?? null,
        );
      },
    },

    loyaltyRedemption: {
      findUnique: async (args: {
        where: {
          saleId: number;
        };
      }) => {
        recordCall("FIND_SALE_REDEMPTION");

        return structuredClone(
          redemptions.find((record) => record.saleId === args.where.saleId) ??
            null,
        );
      },

      findMany: async (args: { where: RedemptionFilter; take?: number }) => {
        recordCall(
          args.where.rewardId === undefined
            ? "FIND_DAILY_REDEMPTIONS"
            : "FIND_REWARD_REDEMPTIONS",
        );

        const where = args.where;

        const records = redemptions
          .filter(
            (record) =>
              (where.memberId === undefined ||
                record.memberId === where.memberId) &&
              (where.rewardId === undefined ||
                record.rewardId === where.rewardId) &&
              (where.redemptionDate === undefined ||
                record.redemptionDate === where.redemptionDate) &&
              (where.status === undefined ||
                where.status.in.includes(record.status)),
          )
          .sort((a, b) => a.id - b.id);

        return structuredClone(records.slice(0, args.take ?? records.length));
      },
    },

    loyaltyReviewCase: {
      findMany: async () => [],
    },

    loyaltyReward: {
      findMany: async (args: {
        where: {
          memberId: number;
          status: string;
          issuedAt: { lte: Date };
          expiresAt: { gt: Date };
          redeemedAt: null;
          expiredAt: null;
          revokedAt: null;
        };
      }) => {
        recordCall("FIND_AVAILABLE_REWARDS");

        const where = args.where;

        return structuredClone(
          rewards
            .filter(
              (reward) =>
                reward.memberId === where.memberId &&
                reward.status === where.status &&
                reward.issuedAt <= where.issuedAt.lte &&
                reward.expiresAt > where.expiresAt.gt &&
                reward.redeemedAt === where.redeemedAt &&
                reward.expiredAt === where.expiredAt &&
                reward.revokedAt === where.revokedAt,
            )
            .sort(
              (a, b) =>
                a.earnedAt.getTime() - b.earnedAt.getTime() || a.id - b.id,
            ),
        );
      },
    },

    customer: {
      findUnique: async (args: {
        where: {
          id: number;
        };
      }) => {
        recordCall("FIND_CUSTOMER");

        return args.where.id === member.customerId
          ? {
              id: member.customerId,
              phone: member.verifiedPhone,
            }
          : null;
      },
    },

    sale: {
      findMany: async (args: {
        where: {
          id?: {
            not: number;
          };
        };
      }) => {
        recordCall("FIND_PURCHASE_HISTORY");

        return structuredClone(
          sales
            .filter(
              (sale) =>
                sale.id !== args.where.id?.not &&
                (sale.saleAppointments.some(
                  (link) => link.appointment.customerId === member.customerId,
                ) ||
                  sale.lineItems.some(
                    (item) =>
                      item.appointment?.customerId === member.customerId,
                  )),
            )
            .sort((a, b) => a.id - b.id),
        );
      },
    },
  } as unknown as Prisma.TransactionClient;

  return {
    tx,
    calls,
    rewards,
    redemptions,
    sales,
  };
}

function evaluate(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyRedemptionEligibilityServiceInput> = {},
) {
  return loadLoyaltyRedemptionEligibility(tx, {
    program,
    member,
    customerId: member.customerId,
    eligibleSubtotal: 100000,
    regularDiscountTotal: 0,
    now,
    ...changes,
  });
}

async function preview(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyRedemptionEligibilityServiceInput> = {},
) {
  const result = await evaluate(tx, changes);

  if (!result.success) {
    throw new Error(result.reason);
  }

  return result.data;
}

async function expectRejected(
  tx: Prisma.TransactionClient,
  changes: Partial<LoyaltyRedemptionEligibilityServiceInput>,
  reason: LoyaltyFailureReason,
) {
  const result = await evaluate(tx, changes);

  if (result.success) {
    assert.fail("Expected redemption rejection.");
  }

  assert.equal(result.reason, reason);
}

test("blocks redemption while a previous refund requires reconciliation", async () => {
  const db = createMockTransaction({ pendingRefund: true });
  await expectRejected(db.tx, {}, "REQUIRES_OWNER_REVIEW");
  assert.ok(!db.calls.includes("FIND_AVAILABLE_REWARDS"));
});

test("propagates pending refund lookup failures", async () => {
  const db = createMockTransaction({ failRead: "FIND_PENDING_REFUND" });
  await assert.rejects(() => evaluate(db.tx), /Simulated failure: FIND_PENDING_REFUND/);
});

// Financial commission policies.

test("loads an eligible milestone reward", async () => {
  const db = createMockTransaction();

  const result = await preview(db.tx);

  assert.equal(result.preview.rewardId, 100);
  assert.equal(result.preview.rewardType, "VISIT_MILESTONE");
});

test("milestone redemption protects technician commissions", async () => {
  const db = createMockTransaction();

  const { preview: result } = await preview(db.tx);

  assert.equal(result.discountAmount, 20000);
  assert.equal(result.finalEligibleAmount, 80000);
  assert.equal(result.protectedCommissionBaseAmount, 20000);
});

test("welcome redemption shares the discount with the technician", async () => {
  const db = createMockTransaction({
    rewards: [welcome()],
  });

  const { preview: result } = await preview(db.tx);

  assert.equal(result.discountAmount, 10000);
  assert.equal(result.finalEligibleAmount, 90000);
  assert.equal(result.protectedCommissionBaseAmount, 0);
});

test("preserves the original milestone discount cap", async () => {
  const db = createMockTransaction();

  const { preview: result } = await preview(db.tx, {
    eligibleSubtotal: 300000,
  });

  assert.equal(result.discountAmount, 40000);
  assert.equal(result.protectedCommissionBaseAmount, 40000);
});

test("preserves the original welcome discount cap", async () => {
  const db = createMockTransaction({
    rewards: [welcome()],
  });

  const { preview: result } = await preview(db.tx, {
    eligibleSubtotal: 300000,
  });

  assert.equal(result.discountAmount, 20000);
  assert.equal(result.protectedCommissionBaseAmount, 0);
});

test("rejects invalid milestone commission policies", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone({
        protectTechnicianCommissions: false,
      }),
    ],
  });

  await expectRejected(db.tx, {}, "INVALID_REWARD_TERMS");
});

test("rejects invalid welcome commission policies", async () => {
  const db = createMockTransaction({
    rewards: [
      welcome({
        protectTechnicianCommissions: true,
      }),
    ],
  });

  await expectRejected(db.tx, {}, "INVALID_REWARD_TERMS");
});

// Oldest eligible reward selection.

test("selects the oldest eligible reward", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone({
        id: 102,
        idempotencyKey: "loyalty-milestone:1:6-7-8-9-10",
        earnedAt: new Date("2026-11-15T15:00:00.000Z"),
        issuedAt: new Date("2026-11-15T15:00:00.000Z"),
      }),
      milestone(),
    ],
  });

  const result = await preview(db.tx);

  assert.equal(result.preview.rewardId, 100);
});

test("breaks equal earned timestamps using the reward ID", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone({
        id: 102,
        idempotencyKey: "loyalty-milestone:1:6-7-8-9-10",
      }),
      milestone({ id: 100 }),
    ],
  });

  const result = await preview(db.tx);

  assert.equal(result.preview.rewardId, 100);
});

test("accepts the explicitly requested oldest eligible reward", async () => {
  const db = createMockTransaction();

  const result = await preview(db.tx, {
    requestedRewardId: 100,
  });

  assert.equal(result.preview.rewardId, 100);
});

test("prevents selecting a newer reward before the oldest eligible one", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone(),
      milestone({
        id: 102,
        idempotencyKey: "loyalty-milestone:1:6-7-8-9-10",
        earnedAt: new Date("2026-11-15T15:00:00.000Z"),
        issuedAt: new Date("2026-11-15T15:00:00.000Z"),
      }),
    ],
  });

  await expectRejected(
    db.tx,
    {
      requestedRewardId: 102,
    },
    "REWARD_NOT_AVAILABLE",
  );
});

test("skips expired rewards", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone({
        id: 99,
        idempotencyKey: "loyalty-milestone:1:11-12-13-14-15",
        expiresAt: now,
      }),
      milestone(),
    ],
  });

  const result = await preview(db.tx);

  assert.equal(result.preview.rewardId, 100);
});

test("skips rewards with unmet purchase minimums", async () => {
  const db = createMockTransaction({
    rewards: [
      welcome({
        minimumPurchase: 150000,
      }),
      milestone(),
    ],
  });

  const result = await preview(db.tx);

  assert.equal(result.preview.rewardId, 100);
});

test("rejects purchases below every reward minimum", async () => {
  const db = createMockTransaction();

  await expectRejected(
    db.tx,
    {
      eligibleSubtotal: 59999,
    },
    "MINIMUM_PURCHASE_NOT_MET",
  );
});

test("accepts the exact reward purchase minimum", async () => {
  const db = createMockTransaction();

  const result = await preview(db.tx, {
    eligibleSubtotal: 60000,
  });

  assert.equal(result.preview.discountAmount, 12000);
});

test("rejects an empty reward collection", async () => {
  const db = createMockTransaction({
    rewards: [],
  });

  await expectRejected(db.tx, {}, "REWARD_NOT_AVAILABLE");
});

test("does not expose another member's rewards", async () => {
  const db = createMockTransaction({
    rewards: [
      milestone({
        memberId: 2,
        idempotencyKey: "loyalty-milestone:2:16-17-18-19-20",
      }),
    ],
  });

  await expectRejected(db.tx, {}, "REWARD_NOT_AVAILABLE");
});

// Welcome purchase history.

test("accepts welcome rewards for genuinely new customers", async () => {
  const db = createMockTransaction({
    rewards: [welcome()],
  });

  const result = await preview(db.tx);

  assert.equal(result.purchaseHistory?.status, "NEW_CUSTOMER");

  assert.equal(result.preview.rewardType, "WELCOME");
});

test("rejects welcome rewards for existing customers", async () => {
  const db = createMockTransaction({
    rewards: [welcome()],
    sales: [previousSale()],
  });

  await expectRejected(db.tx, {}, "WELCOME_REWARD_NOT_ELIGIBLE");
});

test("ambiguous purchase history blocks welcome redemption", async () => {
  const db = createMockTransaction({
    rewards: [welcome()],
    sales: [ambiguousSale()],
  });

  await expectRejected(db.tx, {}, "REQUIRES_OWNER_REVIEW");
});

test("existing customers may still redeem milestone rewards", async () => {
  const db = createMockTransaction({
    rewards: [welcome(), milestone()],
    sales: [previousSale()],
  });

  const result = await preview(db.tx);

  assert.equal(result.preview.rewardType, "VISIT_MILESTONE");

  assert.equal(result.purchaseHistory?.status, "EXISTING_CUSTOMER");
});

test("ambiguous history does not block eligible milestone rewards", async () => {
  const db = createMockTransaction({
    rewards: [welcome(), milestone()],
    sales: [ambiguousSale()],
  });

  const result = await preview(db.tx);

  assert.equal(result.preview.rewardType, "VISIT_MILESTONE");

  assert.equal(result.purchaseHistory?.status, "REQUIRES_REVIEW");
});

test("does not query purchase history for milestone-only rewards", async () => {
  const db = createMockTransaction();

  const result = await preview(db.tx);

  assert.equal(result.purchaseHistory, null);

  assert.ok(!db.calls.includes("FIND_CUSTOMER"));
  assert.ok(!db.calls.includes("FIND_PURCHASE_HISTORY"));
});

test("excludes the current checkout from welcome purchase history", async () => {
  const db = createMockTransaction({
    rewards: [welcome()],
    sales: [
      previousSale({
        id: 500,
      }),
    ],
  });

  const result = await preview(db.tx, {
    saleId: 500,
  });

  assert.equal(result.preview.rewardType, "WELCOME");
});

test("excluding the current checkout preserves earlier history", async () => {
  const db = createMockTransaction({
    rewards: [welcome()],
    sales: [previousSale({ id: 400 }), previousSale({ id: 500 })],
  });

  await expectRejected(
    db.tx,
    {
      saleId: 500,
    },
    "WELCOME_REWARD_NOT_ELIGIBLE",
  );
});

// Redemption history and duplicate protection.

test("supports previews before a sale ID exists", async () => {
  const db = createMockTransaction();

  await preview(db.tx);

  assert.ok(!db.calls.includes("FIND_SALE_REDEMPTION"));
});

test("checks existing sale redemption when a sale ID exists", async () => {
  const db = createMockTransaction();

  await preview(db.tx, {
    saleId: 500,
  });

  assert.ok(db.calls.includes("FIND_SALE_REDEMPTION"));
});

test("rejects previously processed sales", async () => {
  const db = createMockTransaction({
    redemptions: [redemption()],
  });

  await expectRejected(
    db.tx,
    {
      saleId: 500,
    },
    "SALE_ALREADY_PROCESSED",
  );
});

test("reversed redemptions still reserve the original sale ID", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption({
        status: "REVERSED",
        reversedAt: now,
      }),
    ],
  });

  await expectRejected(
    db.tx,
    {
      saleId: 500,
    },
    "SALE_ALREADY_PROCESSED",
  );
});

test("enforces daily redemption limits during preview", async () => {
  const db = createMockTransaction({
    redemptions: [redemption()],
  });

  await expectRejected(db.tx, {}, "DAILY_REDEMPTION_LIMIT_REACHED");
});

test("enforces daily redemption limits with a sale ID", async () => {
  const db = createMockTransaction({
    redemptions: [redemption()],
  });

  await expectRejected(
    db.tx,
    {
      saleId: 501,
    },
    "DAILY_REDEMPTION_LIMIT_REACHED",
  );
});

test("review-required redemptions occupy the daily allowance", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption({
        status: "REQUIRES_REVIEW",
      }),
    ],
  });

  await expectRejected(db.tx, {}, "DAILY_REDEMPTION_LIMIT_REACHED");
});

test("reversed redemptions release the daily allowance", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption({
        status: "REVERSED",
        reversedAt: now,
      }),
    ],
  });

  const result = await preview(db.tx, {
    saleId: 501,
  });

  assert.equal(result.preview.rewardId, 100);
});

test("rejects inconsistent duplicate daily redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption(),
      redemption({
        id: 2,
        rewardId: 102,
        saleId: 501,
      }),
    ],
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /LOYALTY_INCONSISTENT_DAILY_REDEMPTIONS/,
  );
});

test("rejects available rewards with effective previous redemptions", async () => {
  const db = createMockTransaction({
    redemptions: [
      redemption({
        redemptionDate: "2026-11-24",
      }),
    ],
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /LOYALTY_AVAILABLE_REWARD_ALREADY_REDEEMED/,
  );
});

// Program and membership controls.

test("DRAFT mode prevents reward redemption", async () => {
  const db = createMockTransaction();

  await expectRejected(
    db.tx,
    {
      program: {
        ...program,
        status: "DRAFT",
      },
    },
    "PROGRAM_INACTIVE",
  );
});

test("PAUSED mode honors previously issued rewards", async () => {
  const db = createMockTransaction();

  const result = await preview(db.tx, {
    program: {
      ...program,
      status: "PAUSED",
      pausedAt: now,
    },
  });

  assert.equal(result.preview.rewardId, 100);
});

test("rejects suspended memberships", async () => {
  const db = createMockTransaction();

  await expectRejected(
    db.tx,
    {
      member: {
        ...member,
        status: "SUSPENDED",
      },
    },
    "MEMBER_SUSPENDED",
  );
});

test("rejects mismatched customer identities", async () => {
  const db = createMockTransaction();

  await expectRejected(
    db.tx,
    {
      customerId: 20,
    },
    "CUSTOMER_NOT_ELIGIBLE",
  );
});

test("requires verified phone ownership", async () => {
  const db = createMockTransaction();

  await expectRejected(
    db.tx,
    {
      member: {
        ...member,
        phoneVerifiedAt: null,
      },
    },
    "PHONE_NOT_VERIFIED",
  );
});

test("requires program terms acceptance", async () => {
  const db = createMockTransaction();

  await expectRejected(
    db.tx,
    {
      member: {
        ...member,
        termsAcceptedAt: null,
      },
    },
    "CONSENT_REQUIRED",
  );
});

test("rejects discount stacking before database reads", async () => {
  const db = createMockTransaction();

  await expectRejected(
    db.tx,
    {
      regularDiscountTotal: 10000,
    },
    "DISCOUNT_STACKING_NOT_ALLOWED",
  );

  assert.equal(db.calls.length, 0);
});

test("rejects invalid financial amounts before database reads", async () => {
  const db = createMockTransaction();

  await expectRejected(
    db.tx,
    {
      eligibleSubtotal: -10000,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );

  assert.equal(db.calls.length, 0);
});

test("rejects invalid sale identifiers", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      evaluate(db.tx, {
        saleId: 0,
      }),
    /LOYALTY_INVALID_SALE_ID/,
  );
});

test("rejects invalid requested reward identifiers", async () => {
  const db = createMockTransaction();

  await expectRejected(
    db.tx,
    {
      requestedRewardId: -1,
    },
    "REWARD_NOT_FOUND",
  );
});

test("rejects invalid redemption timestamps", async () => {
  const db = createMockTransaction();

  await assert.rejects(
    () =>
      evaluate(db.tx, {
        now: new Date("invalid"),
      }),
    /LOYALTY_INVALID_REDEMPTION_TIMESTAMP/,
  );
});

// Failure propagation and read-only behavior.

test("propagates daily redemption lookup failures", async () => {
  const db = createMockTransaction({
    failRead: "FIND_DAILY_REDEMPTIONS",
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /Simulated failure: FIND_DAILY_REDEMPTIONS/,
  );
});

test("propagates available reward lookup failures", async () => {
  const db = createMockTransaction({
    failRead: "FIND_AVAILABLE_REWARDS",
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /Simulated failure: FIND_AVAILABLE_REWARDS/,
  );
});

test("propagates purchase history lookup failures", async () => {
  const db = createMockTransaction({
    rewards: [welcome()],
    failRead: "FIND_PURCHASE_HISTORY",
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /Simulated failure: FIND_PURCHASE_HISTORY/,
  );
});

test("propagates effective reward redemption lookup failures", async () => {
  const db = createMockTransaction({
    failRead: "FIND_REWARD_REDEMPTIONS",
  });

  await assert.rejects(
    () => evaluate(db.tx),
    /Simulated failure: FIND_REWARD_REDEMPTIONS/,
  );
});

test("preview does not consume or modify rewards", async () => {
  const db = createMockTransaction({
    rewards: [welcome(), milestone()],
  });

  const before = structuredClone({
    rewards: db.rewards,
    redemptions: db.redemptions,
    sales: db.sales,
  });

  await preview(db.tx);

  assert.deepEqual(
    {
      rewards: db.rewards,
      redemptions: db.redemptions,
      sales: db.sales,
    },
    before,
  );
});

test("repeated previews do not reserve a reward", async () => {
  const db = createMockTransaction();

  const first = await preview(db.tx);
  const second = await preview(db.tx);

  assert.deepEqual(first, second);
  assert.equal(db.redemptions.length, 0);
  assert.equal(db.rewards[0].status, "AVAILABLE");
});
