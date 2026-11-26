import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";

import type { Prisma } from "../src/generated/prisma/client";

import { getWeeklySalesSnapshot } from "../src/lib/sales/weekly-review-snapshot";

const week = "2026-11-23";

const date = new Date("2026-11-25T00:00:00.000Z");

function createRedemption() {
  return {
    id: 1,
    memberId: 1,
    rewardId: 100,
    status: "COMPLETED",

    eligibleSubtotal: 100000,
    discountPercent: 20,
    maximumDiscount: 40000,
    minimumPurchase: 60000,

    discountAmount: 20000,
    finalEligibleAmount: 80000,
    protectedCommissionBaseAmount: 20000,

    reward: {
      type: "VISIT_MILESTONE",
      protectTechnicianCommissions: true,
      discountPercent: 20,
      maximumDiscount: 40000,
      minimumPurchase: 60000,
    },
  };
}

function createSale(mode: "regular" | "welcome" | "milestone" = "regular") {
  const discount =
    mode === "welcome" ? 10000 : mode === "milestone" ? 20000 : 0;

  const finalTotal = 100000 - discount;

  const production = mode === "milestone" ? 100000 : finalTotal;

  const redemption = mode === "regular" ? null : createRedemption();

  if (redemption && mode === "welcome") {
    redemption.discountPercent = 10;
    redemption.maximumDiscount = 20000;
    redemption.discountAmount = 10000;
    redemption.finalEligibleAmount = 90000;
    redemption.protectedCommissionBaseAmount = 0;

    redemption.reward = {
      type: "WELCOME",
      protectTechnicianCommissions: false,
      discountPercent: 10,
      maximumDiscount: 20000,
      minimumPurchase: 60000,
    };
  }

  return {
    id: 500,
    createdAt: date,
    subtotal: 100000,
    discountTotal: discount,
    finalTotal,

    loyaltyRedemption: redemption,

    lineItems: [
      {
        id: 1,
        itemType: "SERVICE",
        itemId: 1,
        itemName: "Manicura",
        unitPrice: 100000,
        employeeId: 10,
        appointmentId: 1,
        parentLineItemId: null,
      },
    ],

    payments: [
      {
        id: 1,
        paymentMethod: "CASH",
        amount: finalTotal,
        processingFee: 0,
      },
    ],

    commissions: [
      {
        id: 1,
        employeeId: 10,
        commissionBase: production,
      },
    ],

    tips: [],

    saleAppointments: [
      {
        appointmentId: 1,
        appointment: {
          date,
          employeeId: 10,
          startTime: "10:00",
        },
      },
    ],
  };
}

async function snapshot(sale: ReturnType<typeof createSale>) {
  const tx = {
    sale: {
      findMany: async () => structuredClone([sale]),
    },
  } as unknown as Prisma.TransactionClient;

  return getWeeklySalesSnapshot(tx, week);
}

test("ordinary sales preserve existing weekly reconciliation", async () => {
  const result = await snapshot(createSale());

  assert.equal(result.canReview, true);
  assert.equal(result.salesTotal, 100000);
  assert.deepEqual(result.issues, []);
});

test("ordinary sales preserve the original snapshot fingerprint", async () => {
  const sale = createSale();

  const { loyaltyRedemption, ...originalSale } = sale;

  const expectedHash = createHash("sha256")
    .update(JSON.stringify([originalSale]))
    .digest("hex");

  const result = await snapshot(sale);

  assert.equal(result.snapshotHash, expectedHash);
});

test("welcome discounts reconcile reduced technician production", async () => {
  const result = await snapshot(createSale("welcome"));

  assert.equal(result.canReview, true);
  assert.equal(result.salesTotal, 90000);
  assert.deepEqual(result.issues, []);
});

test("milestone discounts reconcile protected technician production", async () => {
  const result = await snapshot(createSale("milestone"));

  assert.equal(result.canReview, true);
  assert.equal(result.salesTotal, 80000);
  assert.deepEqual(result.issues, []);
});

test("milestone discounts reject incorrectly reduced commission production", async () => {
  const sale = createSale("milestone");

  sale.commissions[0].commissionBase = 80000;

  const result = await snapshot(sale);

  assert.equal(result.canReview, false);

  assert.ok(result.issues[0].codes.includes("PRODUCCION_NO_CONCILIA"));
});

test("weekly reconciliation rejects unsupported commission protection", async () => {
  const sale = createSale("milestone");

  sale.loyaltyRedemption!.protectedCommissionBaseAmount = 10000;

  const result = await snapshot(sale);

  assert.equal(result.canReview, false);

  assert.ok(result.issues[0].codes.includes("FIDELIZACION_NO_CONCILIA"));
});

test("weekly reconciliation rejects protected welcome discounts", async () => {
  const sale = createSale("welcome");

  sale.loyaltyRedemption!.protectedCommissionBaseAmount = 10000;

  const result = await snapshot(sale);

  assert.equal(result.canReview, false);

  assert.ok(result.issues[0].codes.includes("FIDELIZACION_NO_CONCILIA"));
});

test("disputed redemptions require financial reconciliation", async () => {
  const sale = createSale("milestone");

  sale.loyaltyRedemption!.status = "REQUIRES_REVIEW";

  const result = await snapshot(sale);

  assert.equal(result.canReview, false);

  assert.ok(result.issues[0].codes.includes("FIDELIZACION_NO_CONCILIA"));
});

test("protected production does not increase expected customer payments", async () => {
  const sale = createSale("milestone");

  sale.payments[0].amount = 100000;

  const result = await snapshot(sale);

  assert.equal(result.canReview, false);

  assert.ok(result.issues[0].codes.includes("PAGOS_NO_CONCILIAN"));
});

test("loyalty redemption evidence contributes to the weekly fingerprint", async () => {
  const sale = createSale("milestone");

  const original = await snapshot(sale);

  sale.loyaltyRedemption!.status = "REQUIRES_REVIEW";

  const changed = await snapshot(sale);

  assert.notEqual(original.snapshotHash, changed.snapshotHash);
});
