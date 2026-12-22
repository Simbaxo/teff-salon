import assert from "node:assert/strict";

import { createMilestoneHistoryFixtures } from "./helpers/loyalty-milestone-history";

import type { LoyaltyReviewCase } from "../src/generated/prisma/client";

import {
  prepareLoyaltyReviewCase,
  type LoyaltyReviewCaseInput,
} from "../src/lib/loyalty/review-case-validation";

import { loadLoyaltyRedemptionEligibility } from "../src/lib/loyalty/redemption-eligibility";

import { recordLoyaltyReviewCase } from "../src/lib/loyalty/review-case-repository";
import { test } from "node:test";

import type { Prisma, LoyaltyReward } from "../src/generated/prisma/client";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  redeemLoyaltyReward,
  type RedeemLoyaltyRewardInput,
} from "../src/lib/loyalty/redeem-reward";

import { calculateLoyaltyDiscount } from "../src/lib/loyalty/discounts";

import { reverseLoyaltyRedemption } from "../src/lib/loyalty/redemption-reversal";

import { restoreLoyaltyRedeemedReward } from "../src/lib/loyalty/reward-restoration";

import type {
  LoyaltyStamp,
  LoyaltyQualifyingVisit,
} from "../src/generated/prisma/client";

import type {
  LoyaltyProgramConfig,
  LoyaltyMemberRecord,
} from "../src/lib/loyalty/types";

import {
  createLoyaltyTestDatabase,
  type LoyaltyTestSale,
  type LoyaltyTestTransactionOptions,
} from "./helpers/loyalty-transaction";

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
    memberId: member.id,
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

function secondMilestone(): LoyaltyReward {
  return milestone({
    id: 102,
    earnedAt: new Date("2026-11-15T15:00:00.000Z"),
    issuedAt: new Date("2026-11-15T15:00:00.000Z"),
    expiresAt: new Date("2027-01-14T15:00:00.000Z"),
    idempotencyKey: "loyalty-milestone:1:6-7-8-9-10",
  });
}

function createSale(
  id: number,
  subtotal: number,
  discountTotal: number,
  changes: Partial<LoyaltyTestSale> = {},
): LoyaltyTestSale {
  const appointment = {
    customerId: member.customerId,
    customer: {
      name: "Test Customer",
    },
  };

  return {
    id,
    subtotal,
    discountTotal,
    finalTotal: subtotal - discountTotal,

    saleAppointments: [{ appointment }],

    lineItems: [
      {
        itemType: "SERVICE",
        unitPrice: subtotal,
        appointment,
      },
    ],

    ...changes,
  };
}

type TestDatabase = ReturnType<typeof createLoyaltyTestDatabase>;

function createDatabase(
  rewards: LoyaltyReward[] = [milestone()],
  sales: LoyaltyTestSale[] = [],
) {
  const history = createMilestoneHistoryFixtures(rewards);

  return createLoyaltyTestDatabase(member, {
    rewards,
    sales,
    ...history,
  });
}

// The shared mock accepts a simplified sale fixture.
// This adapter is test-only and does not represent
// Prisma's real nested sale creation contract.
async function insertTestSale(
  tx: Prisma.TransactionClient,
  sale: LoyaltyTestSale,
): Promise<void> {
  const mockSaleRepository = tx.sale as unknown as {
    create(args: { data: LoyaltyTestSale }): Promise<LoyaltyTestSale>;
  };

  await mockSaleRepository.create({
    data: sale,
  });
}

type CheckoutOptions = {
  saleId?: number;
  subtotal?: number;
  now?: Date;

  saleChanges?: Partial<LoyaltyTestSale>;

  inputChanges?: Partial<RedeemLoyaltyRewardInput>;

  transactionOptions?: LoyaltyTestTransactionOptions;
};

async function checkout(
  db: TestDatabase,
  reward: LoyaltyReward = milestone(),
  options: CheckoutOptions = {},
) {
  const subtotal = options.subtotal ?? 100000;
  const saleId = options.saleId ?? 500;
  const transactionTime = options.now ?? now;

  const calculation = calculateLoyaltyDiscount(subtotal, reward);

  if (!calculation.success) {
    throw new Error(calculation.reason);
  }

  const discount = calculation.data;

  const sale = createSale(
    saleId,
    subtotal,
    discount.discountAmount,
    options.saleChanges,
  );

  const input: RedeemLoyaltyRewardInput = {
    program,
    member: db.snapshot().member,

    customerId: member.customerId,
    saleId,
    requestedRewardId: reward.id,
    recordedByUserId: 7,

    subtotal,
    eligibleSubtotal: subtotal,
    regularDiscountTotal: 0,

    expectedLoyaltyDiscount: discount.discountAmount,

    expectedProtectedCommissionBaseAmount:
      discount.protectedCommissionBaseAmount,

    now: transactionTime,

    ...options.inputChanges,
  };

  return db.transaction(
    transactionTime,
    async (tx) => {
      await insertTestSale(tx, sale);

      return redeemLoyaltyReward(tx, input);
    },
    options.transactionOptions,
  );
}

// Successful redemption and financial reconciliation.

test("successfully redeems a milestone reward", async () => {
  const db = createDatabase();

  const result = await checkout(db);

  assert.equal(result.reward.status, "REDEEMED");
  assert.equal(result.redemption.status, "COMPLETED");
  assert.equal(result.audit.action, "REWARD_REDEEMED");

  const state = db.snapshot();

  assert.equal(state.sales.length, 1);
  assert.equal(state.redemptions.length, 1);
  assert.equal(state.audits.length, 1);
  assert.equal(state.rewards[0].status, "REDEEMED");

  assert.equal(db.calls.at(-1), "COMMIT");
});

test("TEFF funds the entire milestone discount", async () => {
  const db = createDatabase();

  const { financials } = await checkout(db);

  assert.equal(financials.subtotal, 100000);
  assert.equal(financials.discountTotal, 20000);
  assert.equal(financials.finalTotal, 80000);
  assert.equal(financials.commissionBaseTotal, 100000);
  assert.equal(financials.protectedCommissionBaseAmount, 20000);

  const commission = Math.round(financials.commissionBaseTotal * 0.5);

  const salonRevenue = financials.finalTotal - commission;

  assert.equal(commission, 50000);
  assert.equal(salonRevenue, 30000);
});

test("successfully redeems a welcome reward", async () => {
  const reward = welcome();
  const db = createDatabase([reward]);

  const result = await checkout(db, reward);

  assert.equal(result.reward.type, "WELCOME");
  assert.equal(result.reward.status, "REDEEMED");

  assert.equal(result.redemption.discountAmount, 10000);
  assert.equal(result.redemption.protectedCommissionBaseAmount, 0);

  assert.equal(db.snapshot().redemptions.length, 1);
});

test("welcome discounts are shared with the technician", async () => {
  const reward = welcome();
  const db = createDatabase([reward]);

  const { financials } = await checkout(db, reward);

  assert.equal(financials.finalTotal, 90000);
  assert.equal(financials.commissionBaseTotal, 90000);
  assert.equal(financials.protectedCommissionBaseAmount, 0);

  const commission = Math.round(financials.commissionBaseTotal * 0.5);

  const salonRevenue = financials.finalTotal - commission;

  assert.equal(commission, 45000);
  assert.equal(salonRevenue, 45000);
});

test("preserves the milestone discount cap", async () => {
  const db = createDatabase();

  const result = await checkout(db, milestone(), {
    subtotal: 300000,
  });

  assert.equal(result.financials.discountTotal, 40000);
  assert.equal(result.financials.finalTotal, 260000);
  assert.equal(result.financials.commissionBaseTotal, 300000);
});

test("preserves the welcome discount cap", async () => {
  const reward = welcome();
  const db = createDatabase([reward]);

  const result = await checkout(db, reward, {
    subtotal: 300000,
  });

  assert.equal(result.financials.discountTotal, 20000);
  assert.equal(result.financials.finalTotal, 280000);
  assert.equal(result.financials.commissionBaseTotal, 280000);
});

test("preserves the responsible staff member", async () => {
  const db = createDatabase();

  const result = await checkout(db);

  assert.equal(result.redemption.recordedByUserId, 7);
  assert.equal(result.audit.actorUserId, 7);
});

test("preserves original reward terms and expiration", async () => {
  const reward = milestone();
  const db = createDatabase([reward]);

  const result = await checkout(db, reward);

  assert.equal(result.reward.discountPercent, 20);
  assert.equal(result.reward.maximumDiscount, 40000);
  assert.equal(result.reward.minimumPurchase, 60000);

  assert.deepEqual(result.reward.expiresAt, reward.expiresAt);

  assert.deepEqual(result.redemption.rewardExpiresAt, reward.expiresAt);
});

test("reconciles the persisted sale with redemption financials", async () => {
  const db = createDatabase();

  const result = await checkout(db);
  const sale = db.snapshot().sales[0];

  assert.equal(sale.subtotal, result.financials.subtotal);

  assert.equal(sale.discountTotal, result.redemption.discountAmount);

  assert.equal(sale.finalTotal, result.financials.finalTotal);
});

test("persists redemption before consumption and auditing", async () => {
  const db = createDatabase();

  await checkout(db);

  const redemptionIndex = db.calls.indexOf("CREATE_REDEMPTION");

  const consumptionIndex = db.calls.indexOf("UPDATE_REWARD");

  const auditIndex = db.calls.indexOf("AUDIT:REWARD_REDEEMED");

  assert.ok(redemptionIndex >= 0);
  assert.ok(consumptionIndex > redemptionIndex);
  assert.ok(auditIndex > consumptionIndex);
  assert.ok(db.calls.indexOf("COMMIT") > auditIndex);
});

// Sale and financial validation.

test("rejects mismatched persisted sale subtotals", async () => {
  const db = createDatabase();
  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        saleChanges: {
          subtotal: 120000,
        },
      }),
    /LOYALTY_REDEMPTION_SALE_SUBTOTAL_MISMATCH/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects incorrect persisted sale discount totals", async () => {
  const db = createDatabase();
  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        saleChanges: {
          discountTotal: 10000,
        },
      }),
    /LOYALTY_REDEMPTION_SALE_FINANCIAL_MISMATCH/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects incorrect persisted final sale totals", async () => {
  const db = createDatabase();
  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        saleChanges: {
          finalTotal: 90000,
        },
      }),
    /LOYALTY_REDEMPTION_SALE_FINANCIAL_MISMATCH/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("rejects stale checkout discount previews", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        inputChanges: {
          expectedLoyaltyDiscount: 15000,
          expectedProtectedCommissionBaseAmount: 15000,
        },
      }),
    /LOYALTY_REDEMPTION_PREVIEW_MISMATCH/,
  );

  assert.equal(db.snapshot().sales.length, 0);
});

test("rejects missing milestone commission protection", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        inputChanges: {
          expectedProtectedCommissionBaseAmount: 0,
        },
      }),
    /LOYALTY_REDEMPTION_PREVIEW_MISMATCH/,
  );

  assert.equal(db.snapshot().redemptions.length, 0);
});

test("rejects commission protection on welcome discounts", async () => {
  const reward = welcome();
  const db = createDatabase([reward]);

  await assert.rejects(
    () =>
      checkout(db, reward, {
        inputChanges: {
          expectedProtectedCommissionBaseAmount: 10000,
        },
      }),
    /LOYALTY_REDEMPTION_PREVIEW_MISMATCH/,
  );

  assert.equal(db.snapshot().rewards[0].status, "AVAILABLE");
});

test("rejects discount stacking", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        inputChanges: {
          regularDiscountTotal: 10000,
        },
      }),
    /LOYALTY_REDEMPTION_REJECTED:DISCOUNT_STACKING_NOT_ALLOWED/,
  );

  assert.equal(db.snapshot().sales.length, 0);
});

test("rejects eligible spending exceeding the sale subtotal", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        inputChanges: {
          eligibleSubtotal: 120000,
        },
      }),
    /LOYALTY_INVALID_REDEMPTION_FINANCIALS/,
  );
});

// Reward selection and duplicate prevention.

test("rejects choosing a newer reward before the oldest eligible reward", async () => {
  const newer = secondMilestone();

  const db = createDatabase([milestone(), newer]);

  await assert.rejects(
    () => checkout(db, newer),
    /LOYALTY_REDEMPTION_REJECTED:REWARD_NOT_AVAILABLE/,
  );

  assert.equal(db.snapshot().redemptions.length, 0);
});

test("consuming one reward preserves another available reward", async () => {
  const db = createDatabase([milestone(), secondMilestone()]);

  await checkout(db);

  const state = db.snapshot();

  assert.equal(state.rewards[0].status, "REDEEMED");
  assert.equal(state.rewards[1].status, "AVAILABLE");
});

test("prevents a second reward redemption on the same day", async () => {
  const newer = secondMilestone();

  const db = createDatabase([milestone(), newer]);

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, newer, {
        saleId: 501,
      }),
    /LOYALTY_REDEMPTION_REJECTED:DAILY_REDEMPTION_LIMIT_REACHED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("allows another available reward on a subsequent day", async () => {
  const newer = secondMilestone();

  const db = createDatabase([milestone(), newer]);

  await checkout(db);

  await checkout(db, newer, {
    saleId: 501,
    now: new Date("2026-11-26T15:00:00.000Z"),
  });

  const state = db.snapshot();

  assert.equal(state.redemptions.length, 2);
  assert.equal(state.sales.length, 2);
  assert.equal(state.audits.length, 2);

  assert.ok(state.rewards.every((reward) => reward.status === "REDEEMED"));
});

test("rejects repeated redemption of an already processed sale", async () => {
  const db = createDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      db.transaction(now, (tx) =>
        redeemLoyaltyReward(tx, {
          program,
          member,
          customerId: 10,
          saleId: 500,
          requestedRewardId: 100,
          recordedByUserId: 7,
          subtotal: 100000,
          eligibleSubtotal: 100000,
          regularDiscountTotal: 0,
          expectedLoyaltyDiscount: 20000,
          expectedProtectedCommissionBaseAmount: 20000,
          now,
        }),
      ),
    /LOYALTY_REDEMPTION_SALE_ALREADY_PROCESSED/,
  );

  assert.deepEqual(db.snapshot(), before);
});

// Welcome reward eligibility.

test("excludes the current sale from welcome purchase history", async () => {
  const reward = welcome();
  const db = createDatabase([reward]);

  await checkout(db, reward);

  assert.ok(db.calls.includes("FIND_PURCHASE_HISTORY"));

  assert.equal(db.snapshot().redemptions.length, 1);
});

test("rejects welcome discounts for previous customers", async () => {
  const reward = welcome();

  const db = createDatabase([reward], [createSale(400, 35000, 0)]);

  const before = db.snapshot();

  await assert.rejects(
    () => checkout(db, reward),
    /LOYALTY_REDEMPTION_REJECTED:WELCOME_REWARD_NOT_ELIGIBLE/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("ambiguous historical purchases block welcome redemption", async () => {
  const reward = welcome();

  const previous = createSale(400, 100000, 0, {
    saleAppointments: [
      {
        appointment: {
          customerId: 10,
          customer: { name: "Customer A" },
        },
      },
      {
        appointment: {
          customerId: 20,
          customer: { name: "Customer B" },
        },
      },
    ],
    lineItems: [
      {
        itemType: "SERVICE",
        unitPrice: 100000,
        appointment: null,
      },
    ],
  });

  const db = createDatabase([reward], [previous]);

  await assert.rejects(
    () => checkout(db, reward),
    /LOYALTY_REDEMPTION_REJECTED:REQUIRES_OWNER_REVIEW/,
  );

  assert.equal(db.snapshot().redemptions.length, 0);
});

// Program and lifecycle controls.

test("DRAFT mode prevents redemption", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        inputChanges: {
          program: {
            ...program,
            status: "DRAFT",
          },
        },
      }),
    /LOYALTY_REDEMPTION_REJECTED:PROGRAM_INACTIVE/,
  );

  assert.equal(db.snapshot().sales.length, 0);
});

test("PAUSED mode honors previously issued rewards", async () => {
  const db = createDatabase();

  const result = await checkout(db, milestone(), {
    inputChanges: {
      program: {
        ...program,
        status: "PAUSED",
        pausedAt: now,
      },
    },
  });

  assert.equal(result.reward.status, "REDEEMED");
});

test("expired rewards cannot be redeemed", async () => {
  const reward = milestone({
    expiresAt: now,
  });

  const db = createDatabase([reward]);

  await assert.rejects(
    () => checkout(db, reward),
    /LOYALTY_REDEMPTION_REJECTED:REWARD_NOT_AVAILABLE/,
  );

  assert.equal(db.snapshot().redemptions.length, 0);
});

test("revoked rewards cannot be redeemed", async () => {
  const reward = milestone({
    status: "REVOKED",
    revokedAt: now,
  });

  const db = createDatabase([reward]);

  await assert.rejects(
    () => checkout(db, reward),
    /LOYALTY_REDEMPTION_REJECTED:REWARD_NOT_AVAILABLE/,
  );
});

test("successful redemption creates unique audit and redemption keys", async () => {
  const db = createDatabase();

  const result = await checkout(db);

  assert.equal(
    result.redemption.idempotencyKey,
    "loyalty-redemption:checkout:500",
  );

  assert.equal(
    result.audit.idempotencyKey,
    `loyalty-audit:reward-redeemed:${result.redemption.id}`,
  );
});
// Transaction rollback and failure recovery.

test("rolls back the sale when redemption persistence fails", async () => {
  const db = createDatabase();
  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          failRedemptionWrite: true,
        },
      }),
    /Simulated redemption write failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.snapshot().sales.length, 0);
  assert.equal(db.snapshot().redemptions.length, 0);
  assert.equal(db.snapshot().audits.length, 0);
  assert.equal(db.snapshot().rewards[0].status, "AVAILABLE");

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back redemption persistence when reward consumption fails", async () => {
  const db = createDatabase();
  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          failRewardUpdate: true,
        },
      }),
    /Simulated reward update failure/,
  );

  assert.ok(db.calls.includes("CREATE_REDEMPTION"));
  assert.ok(db.calls.includes("UPDATE_REWARD"));

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back redemption when reward consumption conflicts", async () => {
  const db = createDatabase();
  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          rewardUpdateConflict: true,
        },
      }),
    /LOYALTY_REWARD_CONSUMPTION_CONFLICT/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.snapshot().redemptions.length, 0);
  assert.equal(db.snapshot().rewards[0].status, "AVAILABLE");

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back milestone consumption when audit creation fails", async () => {
  const db = createDatabase();
  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          failAuditAction: "REWARD_REDEEMED",
        },
      }),
    /Simulated audit write failure/,
  );

  assert.ok(db.calls.includes("CREATE_REDEMPTION"));
  assert.ok(db.calls.includes("UPDATE_REWARD"));
  assert.ok(db.calls.includes("AUDIT:REWARD_REDEEMED"));

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.snapshot().sales.length, 0);
  assert.equal(db.snapshot().redemptions.length, 0);
  assert.equal(db.snapshot().audits.length, 0);
  assert.equal(db.snapshot().rewards[0].status, "AVAILABLE");

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back welcome redemption when audit creation fails", async () => {
  const reward = welcome();
  const db = createDatabase([reward]);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, reward, {
        transactionOptions: {
          failAuditAction: "REWARD_REDEEMED",
        },
      }),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  const state = db.snapshot();

  assert.equal(state.rewards[0].status, "AVAILABLE");
  assert.equal(state.rewards[0].redeemedAt, null);
  assert.equal(state.rewards[0].protectTechnicianCommissions, false);

  assert.equal(state.sales.length, 0);
  assert.equal(state.redemptions.length, 0);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("successfully retries after redemption persistence failure", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          failRedemptionWrite: true,
        },
      }),
    /Simulated redemption write failure/,
  );

  const result = await checkout(db);

  assert.equal(result.reward.status, "REDEEMED");
  assert.equal(result.redemption.status, "COMPLETED");

  const state = db.snapshot();

  assert.equal(state.sales.length, 1);
  assert.equal(state.redemptions.length, 1);
  assert.equal(state.audits.length, 1);

  assert.equal(db.calls.at(-1), "COMMIT");
});

test("successfully retries after reward consumption failure", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          failRewardUpdate: true,
        },
      }),
    /Simulated reward update failure/,
  );

  const result = await checkout(db);

  assert.equal(result.reward.status, "REDEEMED");
  assert.equal(result.redemption.discountAmount, 20000);

  assert.equal(db.snapshot().redemptions.length, 1);
  assert.equal(db.snapshot().audits.length, 1);
});

test("milestone recovery preserves the fully funded commission policy", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          failAuditAction: "REWARD_REDEEMED",
        },
      }),
    /Simulated audit write failure/,
  );

  const result = await checkout(db);

  assert.equal(result.financials.finalTotal, 80000);
  assert.equal(result.financials.commissionBaseTotal, 100000);
  assert.equal(result.financials.protectedCommissionBaseAmount, 20000);

  assert.equal(db.snapshot().sales.length, 1);
  assert.equal(db.snapshot().redemptions.length, 1);
  assert.equal(db.snapshot().audits.length, 1);
});

test("welcome recovery preserves the shared commission policy", async () => {
  const reward = welcome();
  const db = createDatabase([reward]);

  await assert.rejects(
    () =>
      checkout(db, reward, {
        transactionOptions: {
          failAuditAction: "REWARD_REDEEMED",
        },
      }),
    /Simulated audit write failure/,
  );

  const result = await checkout(db, reward);

  assert.equal(result.reward.status, "REDEEMED");
  assert.equal(result.financials.finalTotal, 90000);
  assert.equal(result.financials.commissionBaseTotal, 90000);
  assert.equal(result.financials.protectedCommissionBaseAmount, 0);

  assert.equal(db.snapshot().sales.length, 1);
  assert.equal(db.snapshot().redemptions.length, 1);
  assert.equal(db.snapshot().audits.length, 1);
});

test("failed redemption does not occupy the daily allowance", async () => {
  const db = createDatabase([milestone(), secondMilestone()]);

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          failRedemptionWrite: true,
        },
      }),
    /Simulated redemption write failure/,
  );

  const result = await checkout(db, milestone(), {
    saleId: 501,
  });

  assert.equal(result.reward.status, "REDEEMED");
  assert.equal(result.redemption.saleId, 501);

  assert.equal(db.snapshot().redemptions.length, 1);
  assert.equal(db.snapshot().sales.length, 1);
});

test("failed redemption preserves other accumulated rewards", async () => {
  const db = createDatabase([milestone(), secondMilestone()]);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          failAuditAction: "REWARD_REDEEMED",
        },
      }),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.ok(
    db.snapshot().rewards.every((reward) => reward.status === "AVAILABLE"),
  );
});

test("recovered redemption cannot be processed again", async () => {
  const db = createDatabase();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          failAuditAction: "REWARD_REDEEMED",
        },
      }),
    /Simulated audit write failure/,
  );

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      db.transaction(now, (tx) =>
        redeemLoyaltyReward(tx, {
          program,
          member: db.snapshot().member,
          customerId: 10,
          saleId: 500,
          requestedRewardId: 100,
          recordedByUserId: 7,
          subtotal: 100000,
          eligibleSubtotal: 100000,
          regularDiscountTotal: 0,
          expectedLoyaltyDiscount: 20000,
          expectedProtectedCommissionBaseAmount: 20000,
          now,
        }),
      ),
    /LOYALTY_REDEMPTION_SALE_ALREADY_PROCESSED/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.snapshot().redemptions.length, 1);
  assert.equal(db.snapshot().audits.length, 1);
});
// Combined redemption reversal and reward restoration.

const refundAt = new Date("2026-11-26T15:00:00.000Z");

function createRestorationFixtures() {
  const reward = milestone();

  const stamps: LoyaltyStamp[] = [];
  const visits: LoyaltyQualifyingVisit[] = [];

  for (let id = 1; id <= 5; id++) {
    const visitDate = `2026-11-0${id + 4}`;

    const visitedAt = new Date(`${visitDate}T15:00:00.000Z`);

    const saleId = 100 + id;

    stamps.push({
      id,
      memberId: member.id,
      saleId,

      rewardId: reward.id,

      status: "CONSUMED",
      source: "CHECKOUT",

      visitDate,

      qualifyingAmount: 100000,
      minimumQualifyingPurchase: 60000,

      programVersion: 1,

      earnedAt: visitedAt,
      issuedAt: visitedAt,
      consumedAt: reward.issuedAt,

      expiredAt: null,
      reversedAt: null,
      reason: null,

      idempotencyKey: `loyalty-stamp:${member.id}:${saleId}`,

      createdAt: visitedAt,
      updatedAt: reward.issuedAt,
    });

    visits.push({
      id,
      memberId: member.id,
      saleId,

      status: "QUALIFIED",
      source: "CHECKOUT",

      visitDate,

      qualifyingAmount: 100000,
      minimumQualifyingPurchase: 60000,

      programVersion: 1,

      visitedAt,
      qualifiedAt: visitedAt,

      stampAwarded: true,

      reversedAt: null,
      reversalReason: null,

      idempotencyKey: `loyalty-visit:${member.id}:${saleId}`,

      createdAt: visitedAt,
      updatedAt: visitedAt,
    });
  }

  return {
    reward,
    stamps,
    visits,
  };
}

function createRestorationDatabase() {
  const fixtures = createRestorationFixtures();

  return createLoyaltyTestDatabase(
    {
      ...member,

      lastQualifyingVisitAt: fixtures.visits[4].visitedAt,
    },
    {
      rewards: [fixtures.reward],
      stamps: fixtures.stamps,
      visits: fixtures.visits,
    },
  );
}

// Test-only transaction composition.
//
// This does not initiate a financial refund.
// Production callers must independently verify
// financial reconciliation before reversing loyalty.
//
// Unresolved restoration results must not commit
// a partially completed reversal transaction.

async function reverseAndRestore(
  db: TestDatabase,
  options: {
    now?: Date;
    saleId?: number;
    transactionOptions?: LoyaltyTestTransactionOptions;
  } = {},
) {
  const transactionTime = options.now ?? refundAt;
  const saleId = options.saleId ?? 500;

  return db.transaction(
    transactionTime,
    async (tx) => {
      const reversal = await reverseLoyaltyRedemption(tx, {
        memberId: member.id,
        saleId,

        correctedEligibleAmount: 0,
        fullyRefunded: true,

        reason: "Full refund",
        actorUserId: 8,

        programVersion: program.version,

        now: transactionTime,
      });

      if (
        reversal.status !== "REVERSED" &&
        reversal.status !== "ALREADY_REVERSED"
      ) {
        throw new Error(`TEST_REVERSAL_BLOCKED:${reversal.status}`);
      }

      const restoration = await restoreLoyaltyRedeemedReward(tx, {
        memberId: member.id,
        saleId,

        reason: "Full refund",
        actorUserId: 8,

        programVersion: program.version,

        now: transactionTime,
      });

      if (restoration.requiresOwnerReview) {
        throw new Error(
          `TEST_RESTORATION_REQUIRES_REVIEW:${restoration.reviewReason}`,
        );
      }

      return {
        reversal,
        restoration,
      };
    },
    options.transactionOptions,
  );
}

test("transactionally reverses and restores a milestone reward", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const result = await reverseAndRestore(db);

  assert.equal(result.reversal.status, "REVERSED");

  assert.equal(result.restoration.status, "RESTORED");

  const state = db.snapshot();

  assert.equal(state.redemptions[0].status, "REVERSED");

  assert.equal(state.rewards[0].status, "AVAILABLE");

  assert.equal(state.rewards[0].redeemedAt, null);

  assert.equal(db.calls.at(-1), "COMMIT");
});

test("combined restoration preserves original reward terms", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const original = db.snapshot().rewards[0];

  await reverseAndRestore(db);

  const reward = db.snapshot().rewards[0];

  assert.equal(reward.id, original.id);

  assert.equal(reward.discountPercent, original.discountPercent);

  assert.equal(reward.maximumDiscount, original.maximumDiscount);

  assert.equal(reward.minimumPurchase, original.minimumPurchase);

  assert.equal(reward.protectTechnicianCommissions, true);

  assert.deepEqual(reward.expiresAt, original.expiresAt);

  assert.equal(reward.idempotencyKey, original.idempotencyKey);
});

test("combined restoration preserves original stamps and visits", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await reverseAndRestore(db);

  const after = db.snapshot();

  assert.deepEqual(after.stamps, before.stamps);
  assert.deepEqual(after.visits, before.visits);
});

test("combined restoration preserves original sale financial records", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await reverseAndRestore(db);

  const after = db.snapshot();

  assert.deepEqual(after.sales, before.sales);

  assert.equal(
    after.redemptions[0].discountAmount,
    before.redemptions[0].discountAmount,
  );

  assert.equal(after.redemptions[0].protectedCommissionBaseAmount, 20000);
});

test("combined restoration writes both reversal and restoration audits", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  await reverseAndRestore(db);

  assert.deepEqual(
    db.snapshot().audits.map((audit) => audit.action),
    ["REWARD_REDEEMED", "REDEMPTION_REVERSED", "REWARD_RESTORED"],
  );
});

test("combined restoration expires rewards outside original validity", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const result = await reverseAndRestore(db, {
    now: new Date("2027-01-10T15:00:00.000Z"),
  });

  assert.equal(result.restoration.status, "EXPIRED");

  const state = db.snapshot();

  assert.equal(state.redemptions[0].status, "REVERSED");

  assert.equal(state.rewards[0].status, "EXPIRED");

  assert.deepEqual(state.rewards[0].expiredAt, milestone().expiresAt);
});

test("rolls back combined restoration when redemption update fails", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reverseAndRestore(db, {
        transactionOptions: {
          failRedemptionUpdate: true,
        },
      }),
    /Simulated redemption update failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back combined restoration on redemption update conflict", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(() =>
    reverseAndRestore(db, {
      transactionOptions: {
        redemptionUpdateConflict: true,
      },
    }),
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back redemption reversal when restoration update fails", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reverseAndRestore(db, {
        transactionOptions: {
          failRewardUpdate: true,
        },
      }),
    /Simulated reward update failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back redemption reversal when restoration update conflicts", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(() =>
    reverseAndRestore(db, {
      transactionOptions: {
        rewardUpdateConflict: true,
      },
    }),
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back combined restoration when reversal auditing fails", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reverseAndRestore(db, {
        transactionOptions: {
          failAuditAction: "REDEMPTION_REVERSED",
        },
      }),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("rolls back both lifecycle changes when restoration auditing fails", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reverseAndRestore(db, {
        transactionOptions: {
          failAuditAction: "REWARD_RESTORED",
        },
      }),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("successfully retries restoration after a failed transaction", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(() =>
    reverseAndRestore(db, {
      transactionOptions: {
        failAuditAction: "REWARD_RESTORED",
      },
    }),
  );

  assert.deepEqual(db.snapshot(), before);

  const result = await reverseAndRestore(db);

  assert.equal(result.restoration.status, "RESTORED");

  assert.equal(db.snapshot().audits.length, 3);
});

test("duplicate combined restoration does not modify committed state", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  await reverseAndRestore(db);

  const before = db.snapshot();

  const result = await reverseAndRestore(db);

  assert.equal(result.reversal.status, "ALREADY_REVERSED");

  assert.equal(result.restoration.status, "ALREADY_PROCESSED");

  assert.deepEqual(db.snapshot(), before);
});

test("a restored milestone reward can be redeemed again", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  await reverseAndRestore(db);

  const second = await checkout(db, milestone(), {
    saleId: 501,

    now: new Date("2026-11-27T15:00:00.000Z"),
  });

  assert.equal(second.reward.status, "REDEEMED");
  assert.equal(second.redemption.status, "COMPLETED");

  const state = db.snapshot();

  assert.equal(state.rewards.length, 1);
  assert.equal(state.redemptions.length, 2);

  assert.equal(state.redemptions[0].status, "REVERSED");

  assert.equal(state.redemptions[1].status, "COMPLETED");
});

test("retrying an old refund preserves a subsequent reward redemption", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  await reverseAndRestore(db);

  await checkout(db, milestone(), {
    saleId: 501,

    now: new Date("2026-11-27T15:00:00.000Z"),
  });

  const before = db.snapshot();

  await reverseAndRestore(db, {
    now: new Date("2026-11-28T15:00:00.000Z"),
  });

  assert.deepEqual(db.snapshot(), before);
});

test("unverified welcome restoration rolls back the simulated reversal", async () => {
  const reward = welcome();

  const db = createDatabase([reward]);

  await checkout(db, reward);

  const before = db.snapshot();

  await assert.rejects(
    () => reverseAndRestore(db),
    /TEST_RESTORATION_REQUIRES_REVIEW:WELCOME_FINANCIAL_REFUND_VERIFICATION_REQUIRED/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.snapshot().redemptions[0].status, "COMPLETED");

  assert.equal(db.snapshot().rewards[0].status, "REDEEMED");

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

// Pending administrative review restrictions.

function createRestrictionCase(
  changes: Partial<LoyaltyReviewCaseInput> = {},
  recordChanges: Partial<LoyaltyReviewCase> = {},
): LoyaltyReviewCase {
  const prepared = prepareLoyaltyReviewCase({
    memberId: member.id,
    saleId: 400,

    rewardId: 100,
    stampId: null,
    redemptionId: 20,

    type: "PARTIAL_REFUND",

    reason: "Pending administrative review",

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

    resolvedByUserId: null,
    resolvedAt: null,
    resolutionNote: null,

    createdAt: now,
    updatedAt: now,

    ...recordChanges,
  };
}

function createRestrictedDatabase(
  reviews: LoyaltyReviewCase[],
  rewards: LoyaltyReward[] = [milestone(), secondMilestone()],
  sales: LoyaltyTestSale[] = [],
) {
  const history = createMilestoneHistoryFixtures(rewards);

  return createLoyaltyTestDatabase(member, {
    rewards,
    sales,
    reviewCases: reviews,
    ...history,
  });
}

type EligibilityOverrides = Partial<
  Parameters<typeof loadLoyaltyRedemptionEligibility>[1]
>;

function previewRestrictedReward(
  db: TestDatabase,
  changes: EligibilityOverrides = {},
  options: LoyaltyTestTransactionOptions = {},
) {
  const input = {
    program,
    member: db.snapshot().member,

    customerId: member.customerId,

    eligibleSubtotal: 100000,
    regularDiscountTotal: 0,

    now,

    ...changes,
  };

  return db.transaction(
    input.now,
    (tx) => loadLoyaltyRedemptionEligibility(tx, input),
    options,
  );
}

// Normal eligibility without pending reviews.

test("redemption remains available without pending administrative reviews", async () => {
  const db = createRestrictedDatabase([]);

  const result = await previewRestrictedReward(db);

  assert.equal(result.success, true);

  assert.equal(result.data.preview.rewardId, 100);
});

test("redemption eligibility loads pending restrictions once", async () => {
  const db = createRestrictedDatabase([]);

  await previewRestrictedReward(db);

  assert.equal(
    db.calls.filter((call) => call === "FIND_REVIEW_RESTRICTIONS").length,
    1,
  );
});

// Targeted reward restrictions.

test("rejects an explicitly requested reward under review", async () => {
  const db = createRestrictedDatabase([createRestrictionCase()]);

  const result = await previewRestrictedReward(db, {
    requestedRewardId: 100,
  });

  assert.equal(result.success, false);

  if (result.success) {
    assert.fail("Restricted reward was accepted");
  }

  assert.equal(result.reason, "REQUIRES_OWNER_REVIEW");
});

test("skips the oldest reward when it is restricted", async () => {
  const db = createRestrictedDatabase([createRestrictionCase()]);

  const result = await previewRestrictedReward(db);

  assert.equal(result.success, true);

  assert.equal(result.data.preview.rewardId, 102);
});

test("permits explicit selection of the oldest unrestricted reward", async () => {
  const db = createRestrictedDatabase([createRestrictionCase()]);

  const result = await previewRestrictedReward(db, {
    requestedRewardId: 102,
  });

  assert.equal(result.success, true);

  assert.equal(result.data.preview.rewardId, 102);
});

test("rejects redemption when all available rewards are restricted", async () => {
  const db = createRestrictedDatabase([
    createRestrictionCase(),

    createRestrictionCase(
      {
        rewardId: 102,
        redemptionId: 21,
        saleId: 401,
      },
      {
        id: 2,
      },
    ),
  ]);

  const result = await previewRestrictedReward(db);

  assert.equal(result.success, false);

  if (result.success) {
    assert.fail("Restricted reward was accepted");
  }

  assert.equal(result.reason, "REQUIRES_OWNER_REVIEW");
});

test("pending review restrictions preserve oldest-first ordering among unrestricted rewards", async () => {
  const thirdReward = milestone({
    id: 103,

    earnedAt: new Date("2026-11-18T15:00:00.000Z"),

    issuedAt: new Date("2026-11-18T15:00:00.000Z"),

    expiresAt: new Date("2027-01-17T15:00:00.000Z"),

    idempotencyKey: "loyalty-milestone:1:11-12-13-14-15",
  });

  const db = createRestrictedDatabase(
    [createRestrictionCase()],
    [milestone(), secondMilestone(), thirdReward],
  );

  const result = await previewRestrictedReward(db, {
    requestedRewardId: 103,
  });

  assert.equal(result.success, false);

  if (result.success) {
    assert.fail("Newer reward bypassed ordering");
  }

  assert.equal(result.reason, "REWARD_NOT_AVAILABLE");
});

// Membership-wide restrictions.

test("blocks all redemptions during unidentified inconsistent activity", async () => {
  const db = createRestrictedDatabase([
    createRestrictionCase({
      type: "INCONSISTENT_ACTIVITY",

      rewardId: null,
      redemptionId: null,
    }),
  ]);

  const result = await previewRestrictedReward(db);

  assert.equal(result.success, false);

  if (result.success) {
    assert.fail("Unsafe redemption was accepted");
  }

  assert.equal(result.reason, "REQUIRES_OWNER_REVIEW");
});

test("inconsistent activity with an identified reward preserves unrelated eligible rewards", async () => {
  const db = createRestrictedDatabase([
    createRestrictionCase({
      type: "INCONSISTENT_ACTIVITY",
    }),
  ]);

  const result = await previewRestrictedReward(db);

  assert.equal(result.success, true);

  assert.equal(result.data.preview.rewardId, 102);
});

// Sale-specific restrictions.

test("blocks all redemptions for the current sale under review", async () => {
  const db = createRestrictedDatabase([
    createRestrictionCase({
      saleId: 500,
    }),
  ]);

  const result = await previewRestrictedReward(db, {
    saleId: 500,
    requestedRewardId: 102,
  });

  assert.equal(result.success, false);

  if (result.success) {
    assert.fail("Disputed sale was accepted");
  }

  assert.equal(result.reason, "REQUIRES_OWNER_REVIEW");
});

test("blocks unknown customer attribution for the current sale", async () => {
  const db = createRestrictedDatabase([
    createRestrictionCase({
      type: "AMBIGUOUS_CUSTOMER_ATTRIBUTION",

      memberId: null,
      saleId: 500,

      rewardId: null,
      stampId: null,
      redemptionId: null,
    }),
  ]);

  const result = await previewRestrictedReward(db, {
    saleId: 500,
  });

  assert.equal(result.success, false);

  if (result.success) {
    assert.fail("Ambiguous sale was accepted");
  }

  assert.equal(result.reason, "REQUIRES_OWNER_REVIEW");
});

test("unrelated reviews belonging to another member do not block redemption", async () => {
  const db = createRestrictedDatabase([
    createRestrictionCase({
      memberId: 2,
      saleId: 400,
      rewardId: 200,
    }),
  ]);

  const result = await previewRestrictedReward(db);

  assert.equal(result.success, true);

  assert.equal(result.data.preview.rewardId, 100);
});

test("another member's review blocks a shared disputed sale", async () => {
  const db = createRestrictedDatabase([
    createRestrictionCase({
      memberId: 2,
      saleId: 500,
      rewardId: 200,
    }),
  ]);

  const result = await previewRestrictedReward(db, {
    saleId: 500,
  });

  assert.equal(result.success, false);

  if (result.success) {
    assert.fail("Shared disputed sale was accepted");
  }

  assert.equal(result.reason, "REQUIRES_OWNER_REVIEW");
});

// Welcome reward restrictions.

test("blocks welcome rewards under refund verification", async () => {
  const db = createRestrictedDatabase(
    [
      createRestrictionCase({
        type: "WELCOME_REFUND_VERIFICATION",

        rewardId: 101,

        fullyRefunded: true,
        correctedEligibleAmount: 0,
      }),
    ],
    [welcome()],
  );

  const result = await previewRestrictedReward(db);

  assert.equal(result.success, false);

  if (result.success) {
    assert.fail("Disputed welcome reward was accepted");
  }

  assert.equal(result.reason, "REQUIRES_OWNER_REVIEW");
});

test("welcome refund verification preserves unrelated milestone rewards", async () => {
  const db = createRestrictedDatabase(
    [
      createRestrictionCase({
        type: "WELCOME_REFUND_VERIFICATION",

        rewardId: 101,

        fullyRefunded: true,
        correctedEligibleAmount: 0,
      }),
    ],
    [welcome(), milestone()],
  );

  const result = await previewRestrictedReward(db);

  assert.equal(result.success, true);

  assert.equal(result.data.preview.rewardId, 100);
});

test("does not load welcome purchase history when welcome rewards are restricted", async () => {
  const db = createRestrictedDatabase(
    [
      createRestrictionCase({
        type: "WELCOME_REFUND_VERIFICATION",

        rewardId: 101,

        fullyRefunded: true,
        correctedEligibleAmount: 0,
      }),
    ],
    [welcome()],
  );

  await previewRestrictedReward(db);

  assert.ok(!db.calls.includes("FIND_PURCHASE_HISTORY"));
});

// Final checkout enforcement.

test("final checkout rejects a restricted milestone reward", async () => {
  const db = createRestrictedDatabase([createRestrictionCase()]);

  const before = db.snapshot();

  await assert.rejects(
    () => checkout(db, milestone()),
    /LOYALTY_REDEMPTION_REJECTED:REQUIRES_OWNER_REVIEW/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("final checkout permits an unrelated eligible milestone reward", async () => {
  const db = createRestrictedDatabase([createRestrictionCase()]);

  await checkout(db, secondMilestone());

  const state = db.snapshot();

  assert.equal(state.redemptions.length, 1);

  assert.equal(state.redemptions[0].rewardId, 102);

  assert.equal(state.redemptions[0].discountAmount, 20000);

  assert.equal(state.redemptions[0].protectedCommissionBaseAmount, 20000);

  assert.equal(
    state.rewards.find((reward) => reward.id === 100)?.status,
    "AVAILABLE",
  );

  assert.equal(state.reviewCases[0].status, "PENDING");
});

test("final checkout cannot redeem a welcome reward under review", async () => {
  const db = createRestrictedDatabase(
    [
      createRestrictionCase({
        type: "WELCOME_REFUND_VERIFICATION",

        rewardId: 101,

        fullyRefunded: true,
        correctedEligibleAmount: 0,
      }),
    ],
    [welcome()],
  );

  const before = db.snapshot();

  await assert.rejects(
    () => checkout(db, welcome()),
    /LOYALTY_REDEMPTION_REJECTED:REQUIRES_OWNER_REVIEW/,
  );

  assert.deepEqual(db.snapshot(), before);
});

// Stale checkout preview protection.

test("revalidates restrictions created after a successful checkout preview", async () => {
  const db = createRestrictedDatabase(
    [],
    [milestone()],
    [createSale(400, 100000, 0)],
  );

  const preview = await previewRestrictedReward(db, {
    requestedRewardId: 100,
  });

  assert.equal(preview.success, true);

  // Persist a new administrative review after
  // the original checkout preview.

  await db.transaction(now, async (tx) => {
    await recordLoyaltyReviewCase(tx, {
      memberId: member.id,
      saleId: 400,

      rewardId: 100,
      stampId: null,
      redemptionId: null,

      type: "INCONSISTENT_ACTIVITY",

      reason: "Reward requires administrative verification",

      correctedEligibleAmount: 50000,
      fullyRefunded: false,

      programVersion: 1,
      actorUserId: 8,

      now,
    });
  });

  const beforeCheckout = db.snapshot();

  assert.equal(beforeCheckout.reviewCases.length, 1);

  await assert.rejects(
    () => checkout(db, milestone()),
    /LOYALTY_REDEMPTION_REJECTED:REQUIRES_OWNER_REVIEW/,
  );

  assert.deepEqual(db.snapshot(), beforeCheckout);

  assert.equal(db.snapshot().rewards[0].status, "AVAILABLE");
});

// Database lookup failure protection.

test("eligibility fails safely when review restriction lookup fails", async () => {
  const db = createRestrictedDatabase([]);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      previewRestrictedReward(
        db,
        {},
        {
          failReviewRestrictionRead: true,
        },
      ),
    /Simulated review restriction lookup failure/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("checkout rolls back the sale when restriction lookup fails", async () => {
  const db = createRestrictedDatabase([]);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      checkout(db, milestone(), {
        transactionOptions: {
          failReviewRestrictionRead: true,
        },
      }),
    /Simulated review restriction lookup failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("checkout can retry successfully after a restriction lookup failure", async () => {
  const db = createRestrictedDatabase([]);

  await assert.rejects(() =>
    checkout(db, milestone(), {
      transactionOptions: {
        failReviewRestrictionRead: true,
      },
    }),
  );

  await checkout(db, milestone());

  const state = db.snapshot();

  assert.equal(state.sales.length, 1);
  assert.equal(state.redemptions.length, 1);
  assert.equal(state.audits.length, 1);

  assert.equal(state.rewards[0].status, "REDEEMED");
});

// Administrative restrictions must not leave
// a partially reversed redemption transaction.

test("pending restoration review rolls back the preceding redemption reversal", async () => {
  const original = createRestorationDatabase();

  await checkout(original, milestone());

  const state = original.snapshot();

  const db = createLoyaltyTestDatabase(state.member, {
    ...state,

    reviewCases: [
      createRestrictionCase({
        saleId: 500,

        rewardId: 100,

        redemptionId: state.redemptions[0].id,

        type: "REWARD_RESTORATION_BLOCKED",

        correctedEligibleAmount: 0,
        fullyRefunded: true,
      }),
    ],
  });

  const before = db.snapshot();

  await assert.rejects(
    () => reverseAndRestore(db),
    /TEST_RESTORATION_REQUIRES_REVIEW:PENDING_ADMINISTRATIVE_REVIEW/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.snapshot().redemptions[0].status, "COMPLETED");

  assert.equal(db.snapshot().rewards[0].status, "REDEEMED");

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("disputed milestone stamp rolls back the redemption reversal", async () => {
  const original = createRestorationDatabase();

  await checkout(original, milestone());

  const state = original.snapshot();

  const db = createLoyaltyTestDatabase(state.member, {
    ...state,

    reviewCases: [
      createRestrictionCase({
        type: "MANUAL_STAMP_REVIEW",

        rewardId: null,
        redemptionId: null,

        stampId: state.stamps[0].id,
      }),
    ],
  });

  const before = db.snapshot();

  await assert.rejects(
    () => reverseAndRestore(db),
    /TEST_RESTORATION_REQUIRES_REVIEW:MILESTONE_STAMP_PENDING_REVIEW/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("restriction lookup failure rolls back the preceding redemption reversal", async () => {
  const db = createRestorationDatabase();

  await checkout(db, milestone());

  const before = db.snapshot();

  await assert.rejects(
    () =>
      reverseAndRestore(db, {
        transactionOptions: {
          failReviewRestrictionRead: true,
        },
      }),
    /Simulated review restriction lookup failure/,
  );

  assert.deepEqual(db.snapshot(), before);

  assert.equal(db.snapshot().redemptions[0].status, "COMPLETED");

  assert.equal(db.snapshot().rewards[0].status, "REDEEMED");

  assert.equal(db.calls.at(-1), "ROLLBACK");
});

test("restoration succeeds after a temporary restriction lookup failure", async () => {
  const db = createRestorationDatabase();

  await checkout(db, milestone());

  await assert.rejects(() =>
    reverseAndRestore(db, {
      transactionOptions: {
        failReviewRestrictionRead: true,
      },
    }),
  );

  await reverseAndRestore(db);

  const state = db.snapshot();

  assert.equal(state.redemptions[0].status, "REVERSED");

  assert.equal(state.rewards[0].status, "AVAILABLE");

  assert.equal(
    state.audits.filter((audit) => audit.action === "REWARD_RESTORED").length,
    1,
  );
});

// Combined sale correction orchestration.

import {
  applyLoyaltySaleCorrection,
  LoyaltyCorrectionReviewRequired,
  type LoyaltySaleCorrectionTransactionInput,
} from "../src/lib/loyalty/sale-correction";

function correctLoyaltySale(
  db: TestDatabase,
  changes: Partial<LoyaltySaleCorrectionTransactionInput> = {},
  transactionOptions: LoyaltyTestTransactionOptions = {},
) {
  const input: LoyaltySaleCorrectionTransactionInput = {
    program,

    memberId: member.id,
    saleId: 500,

    correctedEligibleAmount: 0,
    fullyRefunded: true,

    reason: "Full refund",
    actorUserId: 8,

    now: refundAt,

    ...changes,
  };

  return db.transaction(
    input.now,
    (tx) => applyLoyaltySaleCorrection(tx, input),
    transactionOptions,
  );
}

test("combined correction revokes an unused milestone and recovers valid stamps", async () => {
  const db = createRestorationDatabase();

  const result = await correctLoyaltySale(db, {
    saleId: 105,
  });

  assert.equal(result.status, "CORRECTED");
  assert.equal(result.reversedStampId, 5);
  assert.equal(result.reversedVisitId, 5);
  assert.equal(result.revokedRewardId, 100);

  assert.deepEqual(
    [...result.recoveredStampIds].sort((a, b) => a - b),
    [1, 2, 3, 4],
  );

  const state = db.snapshot();

  assert.equal(state.rewards[0].status, "REVOKED");

  assert.equal(
    state.stamps.filter((stamp) => stamp.status === "AVAILABLE").length,
    4,
  );

  assert.equal(
    state.stamps.filter((stamp) => stamp.status === "REVERSED").length,
    1,
  );
});

test("combined correction rolls back unused reward revocation when recovery fails", async () => {
  const db = createRestorationDatabase();

  const before = db.snapshot();

  await assert.rejects(
    () =>
      correctLoyaltySale(
        db,
        {
          saleId: 105,
        },
        {
          failAuditAction: "STAMP_RECOVERED",
        },
      ),
    /Simulated audit write failure/,
  );

  assert.deepEqual(db.snapshot(), before);
});

test("combined correction restores a fully refunded milestone redemption", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const result = await correctLoyaltySale(db);

  assert.equal(result.status, "CORRECTED");
  assert.equal(result.restoredRewardId, 100);

  const state = db.snapshot();

  assert.equal(state.rewards[0].status, "AVAILABLE");
  assert.equal(state.redemptions[0].status, "REVERSED");
});

test("combined correction preserves the original reward expiration", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const originalExpiration = db.snapshot().rewards[0].expiresAt;

  await correctLoyaltySale(db);

  assert.deepEqual(db.snapshot().rewards[0].expiresAt, originalExpiration);
});

test("combined correction expires refunded rewards outside original validity", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const result = await correctLoyaltySale(db, {
    now: new Date("2027-01-10T15:00:00.000Z"),
  });

  assert.equal(result.status, "CORRECTED");
  assert.equal(result.expiredRewardId, 100);
  assert.equal(result.restoredRewardId, null);

  assert.equal(db.snapshot().rewards[0].status, "EXPIRED");
});

test("combined correction rolls back redemption when reward restoration fails", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(() =>
    correctLoyaltySale(
      db,
      {},
      {
        failAuditAction: "REWARD_RESTORED",
      },
    ),
  );

  assert.deepEqual(db.snapshot(), before);
});

test("combined correction requires review for a partially refunded redemption", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      correctLoyaltySale(db, {
        correctedEligibleAmount: 70000,
        fullyRefunded: false,
        reason: "Partial refund",
      }),
    (error: unknown) =>
      error instanceof LoyaltyCorrectionReviewRequired &&
      error.review.type === "PARTIAL_REFUND",
  );

  assert.deepEqual(db.snapshot(), before);
});

test("combined correction requires financial verification for welcome refunds", async () => {
  const reward = welcome();

  const db = createDatabase([reward]);

  await checkout(db, reward);

  const before = db.snapshot();

  await assert.rejects(
    () => correctLoyaltySale(db),
    (error: unknown) =>
      error instanceof LoyaltyCorrectionReviewRequired &&
      error.review.type === "WELCOME_REFUND_VERIFICATION",
  );

  assert.deepEqual(db.snapshot(), before);
});

test("combined correction requires review when an earlier stamp supported a redeemed reward", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(
    () =>
      correctLoyaltySale(db, {
        saleId: 105,
      }),
    (error: unknown) =>
      error instanceof LoyaltyCorrectionReviewRequired &&
      error.review.type === "REDEEMED_REWARD_INVALIDATED",
  );

  assert.deepEqual(db.snapshot(), before);
});

test("combined correction does not duplicate completed reward restoration", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  await correctLoyaltySale(db);

  const committed = db.snapshot();

  const repeated = await correctLoyaltySale(db);

  assert.equal(repeated.status, "UNCHANGED");

  assert.deepEqual(db.snapshot(), committed);
});
test("combined correction persists administrative review after rollback", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  let reviewId: number | null = null;

  try {
    await correctLoyaltySale(db, {
      correctedEligibleAmount: 70000,
      fullyRefunded: false,
      reason: "Partial refund",
    });

    assert.fail("Expected administrative review");
  } catch (error) {
    if (!(error instanceof LoyaltyCorrectionReviewRequired)) {
      throw error;
    }

    // Confirm that the original correction rolled back
    // before recording the administrative case.
    assert.deepEqual(db.snapshot(), before);

    const review = await db.transaction(refundAt, (tx) =>
      recordLoyaltyReviewCase(tx, error.review),
    );

    reviewId = review.record.id;

    assert.equal(review.record.status, "PENDING");
    assert.equal(review.record.type, "PARTIAL_REFUND");
  }

  assert.notEqual(reviewId, null);

  const after = db.snapshot();

  assert.equal(after.reviewCases.length, 1);

  assert.deepEqual(after.rewards, before.rewards);
  assert.deepEqual(after.stamps, before.stamps);
  assert.deepEqual(after.visits, before.visits);
  assert.deepEqual(after.redemptions, before.redemptions);
  assert.deepEqual(after.sales, before.sales);
  assert.deepEqual(after.member, before.member);

  assert.equal(
    after.audits.filter((audit) => audit.action === "REVIEW_REQUIRED").length,
    1,
  );

  // A subsequent correction cannot bypass
  // the newly persisted administrative restriction.
  await assert.rejects(
    () => correctLoyaltySale(db),
    /LOYALTY_CORRECTION_PENDING_ADMINISTRATIVE_REVIEW/,
  );

  assert.deepEqual(db.snapshot(), after);
});

test("failed administrative review persistence leaves loyalty records unchanged", async () => {
  const db = createRestorationDatabase();

  await checkout(db);

  const before = db.snapshot();

  await assert.rejects(async () => {
    try {
      await correctLoyaltySale(db, {
        correctedEligibleAmount: 70000,
        fullyRefunded: false,
        reason: "Partial refund",
      });
    } catch (error) {
      if (!(error instanceof LoyaltyCorrectionReviewRequired)) {
        throw error;
      }

      await db.transaction(
        refundAt,
        (tx) => recordLoyaltyReviewCase(tx, error.review),
        {
          failAuditAction: "REVIEW_REQUIRED",
        },
      );

      throw new Error("Expected review persistence failure");
    }
  }, /Simulated audit write failure/);

  assert.deepEqual(db.snapshot(), before);
});

// Read-only member balance and customer progress.

import { loadLoyaltyMemberBalance } from "../src/lib/loyalty/member-balance";

function loadMemberBalance(
  db: TestDatabase,
  changes: Partial<Parameters<typeof loadLoyaltyMemberBalance>[1]> = {},
) {
  const input = {
    program,
    member: db.snapshot().member,
    now,

    ...changes,
  };

  return db.transaction(input.now, (tx) => loadLoyaltyMemberBalance(tx, input));
}

test("member balance starts at zero for a new member", async () => {
  const db = createDatabase([]);

  const balance = await loadMemberBalance(db);

  assert.equal(balance.canViewCard, true);
  assert.equal(balance.canEarnStamps, true);

  assert.equal(balance.progress.availableStamps, 0);
  assert.equal(balance.progress.requiredStamps, 5);
  assert.equal(balance.progress.remainingStamps, 5);
  assert.equal(balance.progress.progressPercent, 0);

  assert.equal(balance.progress.availableRewards, 0);
  assert.equal(balance.canRedeemRewards, false);
});

test("member balance displays three qualifying stamps and correct progress", async () => {
  const fixtures = createRestorationFixtures();

  const stamps = fixtures.stamps.slice(0, 3).map(
    (stamp): LoyaltyStamp => ({
      ...stamp,

      status: "AVAILABLE",
      rewardId: null,
      consumedAt: null,
    }),
  );

  const visits = fixtures.visits.slice(0, 3);

  const db = createLoyaltyTestDatabase(
    {
      ...member,
      lastQualifyingVisitAt: visits[2].visitedAt,
    },
    {
      stamps,
      visits,
    },
  );

  const balance = await loadMemberBalance(db);

  assert.equal(balance.progress.availableStamps, 3);
  assert.equal(balance.progress.remainingStamps, 2);
  assert.equal(balance.progress.progressPercent, 60);

  assert.equal(balance.progress.availableRewards, 0);
  assert.equal(balance.requiresOwnerReview, false);
});

test("member balance displays an earned milestone without counting consumed stamps", async () => {
  const db = createRestorationDatabase();

  const balance = await loadMemberBalance(db);

  assert.equal(balance.progress.availableStamps, 0);
  assert.equal(balance.progress.availableRewards, 1);

  assert.equal(balance.availableMilestoneRewards, 1);
  assert.equal(balance.availableWelcomeRewards, 0);

  assert.equal(balance.rewards[0].discountPercent, 20);
  assert.equal(balance.rewards[0].maximumDiscount, 40000);
  assert.equal(balance.rewards[0].minimumPurchase, 60000);

  assert.equal(balance.canRedeemRewards, true);
});

test("member balance preserves accumulated milestone rewards", async () => {
  const db = createDatabase([milestone(), secondMilestone()]);

  const balance = await loadMemberBalance(db);

  assert.equal(balance.progress.availableRewards, 2);
  assert.equal(balance.availableMilestoneRewards, 2);
  assert.equal(balance.canRedeemRewards, true);
});

test("member balance displays an eligible welcome reward", async () => {
  const db = createDatabase([welcome()]);

  const balance = await loadMemberBalance(db);

  assert.equal(balance.availableWelcomeRewards, 1);
  assert.equal(balance.progress.availableRewards, 1);

  assert.equal(balance.rewards[0].discountPercent, 10);
  assert.equal(balance.rewards[0].maximumDiscount, 20000);
});

test("member balance excludes expired rewards without modifying history", async () => {
  const db = createRestorationDatabase();

  const before = db.snapshot();

  const balance = await loadMemberBalance(db, {
    now: new Date("2027-01-09T15:00:00.000Z"),
  });

  assert.equal(balance.progress.availableRewards, 0);
  assert.equal(balance.canRedeemRewards, false);

  assert.deepEqual(db.snapshot(), before);
});

test("member balance preserves rewards while the program is paused", async () => {
  const db = createRestorationDatabase();

  const balance = await loadMemberBalance(db, {
    program: {
      ...program,
      status: "PAUSED",
      pausedAt: now,
    },
  });

  assert.equal(balance.canViewCard, true);
  assert.equal(balance.canEarnStamps, false);
  assert.equal(balance.canRedeemRewards, true);

  assert.equal(balance.progress.availableRewards, 1);
});

test("member balance hides customer benefits in draft mode", async () => {
  const db = createRestorationDatabase();

  const balance = await loadMemberBalance(db, {
    program: {
      ...program,
      status: "DRAFT",
      launchedAt: null,
    },
  });

  assert.equal(balance.canViewCard, false);
  assert.equal(balance.canEarnStamps, false);
  assert.equal(balance.canRedeemRewards, false);

  assert.equal(balance.progress.availableRewards, 0);
});

test("member balance prevents access for suspended memberships", async () => {
  const db = createRestorationDatabase();

  const balance = await loadMemberBalance(db, {
    member: {
      ...db.snapshot().member,
      status: "SUSPENDED",
      suspendedAt: now,
      suspensionReason: "Administrative review",
    },
  });

  assert.equal(balance.canViewCard, false);
  assert.equal(balance.canRedeemRewards, false);
});

test("member balance requires verified phone ownership", async () => {
  const db = createRestorationDatabase();

  const balance = await loadMemberBalance(db, {
    member: {
      ...db.snapshot().member,
      verifiedPhone: null,
      phoneVerifiedAt: null,
    },
  });

  assert.equal(balance.canViewCard, false);
  assert.equal(balance.canRedeemRewards, false);
});

test("member balance preserves remaining rewards after daily redemption", async () => {
  const db = createDatabase([milestone(), secondMilestone()]);

  await checkout(db);

  const balance = await loadMemberBalance(db);

  assert.equal(balance.progress.availableRewards, 1);
  assert.equal(balance.dailyRedemptionLimitReached, true);
  assert.equal(balance.canRedeemRewards, false);
});

test("member balance retrieval never modifies loyalty records", async () => {
  const db = createRestorationDatabase();

  const before = db.snapshot();

  const first = await loadMemberBalance(db);
  const second = await loadMemberBalance(db);

  assert.deepEqual(first, second);
  assert.deepEqual(db.snapshot(), before);
});
