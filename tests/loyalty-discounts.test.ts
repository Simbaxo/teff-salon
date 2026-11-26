import assert from "node:assert/strict";
import { test } from "node:test";

import {
  calculateLoyaltyDiscount,
  calculateLoyaltyCheckoutFinancials,
  validateLoyaltyDiscountTerms,
  type LoyaltyCheckoutFinancialInput,
} from "../src/lib/loyalty/discounts";

import type {
  LoyaltyDiscountTerms,
  LoyaltyFailureReason,
} from "../src/lib/loyalty/types";

const loyaltyTerms: LoyaltyDiscountTerms = {
  discountPercent: 20,
  maximumDiscount: 40000,
  minimumPurchase: 60000,
  protectTechnicianCommissions: true,
};

const welcomeTerms: LoyaltyDiscountTerms = {
  discountPercent: 10,
  maximumDiscount: 20000,
  minimumPurchase: 60000,
  protectTechnicianCommissions: false,
};

function discount(subtotal: number, terms = loyaltyTerms) {
  const result = calculateLoyaltyDiscount(subtotal, terms);

  if (!result.success) {
    throw new Error(result.reason);
  }

  return result.data;
}

function expectDiscountRejected(
  subtotal: number,
  reason: LoyaltyFailureReason,
  terms = loyaltyTerms,
) {
  const result = calculateLoyaltyDiscount(subtotal, terms);

  if (result.success) {
    throw new Error("Expected discount rejection.");
  }

  assert.equal(result.reason, reason);
}

function financials(input: LoyaltyCheckoutFinancialInput) {
  const result = calculateLoyaltyCheckoutFinancials(input);

  if (!result.success) {
    throw new Error(result.reason);
  }

  return result.data;
}

function expectFinancialsRejected(
  input: LoyaltyCheckoutFinancialInput,
  reason: LoyaltyFailureReason,
) {
  const result = calculateLoyaltyCheckoutFinancials(input);

  if (result.success) {
    throw new Error("Expected financial rejection.");
  }

  assert.equal(result.reason, reason);
}

test("accepts approved loyalty reward terms", () => {
  assert.equal(validateLoyaltyDiscountTerms(loyaltyTerms), true);
});

test("accepts approved welcome reward terms", () => {
  assert.equal(validateLoyaltyDiscountTerms(welcomeTerms), true);
});

test("calculates a 20 percent loyalty discount", () => {
  const result = discount(100000);

  assert.equal(result.discountAmount, 20000);
  assert.equal(result.finalEligibleAmount, 80000);
});

test("calculates a 10 percent welcome discount", () => {
  const result = discount(100000, welcomeTerms);

  assert.equal(result.discountAmount, 10000);
  assert.equal(result.finalEligibleAmount, 90000);
});

test("enforces the 40000 loyalty discount cap", () => {
  const result = discount(300000);

  assert.equal(result.discountAmount, 40000);
  assert.equal(result.finalEligibleAmount, 260000);
});

test("enforces the 20000 welcome discount cap", () => {
  const result = discount(300000, welcomeTerms);

  assert.equal(result.discountAmount, 20000);
  assert.equal(result.finalEligibleAmount, 280000);
});

test("accepts the exact loyalty redemption minimum", () => {
  const result = discount(60000);

  assert.equal(result.discountAmount, 12000);
  assert.equal(result.finalEligibleAmount, 48000);
});

test("accepts the exact welcome purchase minimum", () => {
  const result = discount(60000, welcomeTerms);

  assert.equal(result.discountAmount, 6000);
  assert.equal(result.finalEligibleAmount, 54000);
});

test("rejects purchases below the loyalty minimum", () => {
  expectDiscountRejected(59999, "MINIMUM_PURCHASE_NOT_MET");
});

test("rejects purchases below the welcome minimum", () => {
  expectDiscountRejected(59999, "MINIMUM_PURCHASE_NOT_MET", welcomeTerms);
});

test("rounds discounts to whole Colombian pesos", () => {
  assert.equal(discount(60003).discountAmount, 12001);
});

test("rounds half pesos upward", () => {
  assert.equal(discount(60005, welcomeTerms).discountAmount, 6001);
});

test("preserves immutable issued reward terms", () => {
  const originalTerms = {
    ...loyaltyTerms,
    maximumDiscount: 40000,
  };

  const updatedTerms = {
    ...loyaltyTerms,
    maximumDiscount: 30000,
  };

  assert.equal(discount(250000, originalTerms).discountAmount, 40000);

  assert.equal(discount(250000, updatedTerms).discountAmount, 30000);
});

test("protects the full loyalty discount commission base", () => {
  const result = discount(100000);

  assert.equal(result.protectedCommissionBaseAmount, 20000);
});

test("does not protect the welcome discount commission base", () => {
  const result = discount(100000, welcomeTerms);

  assert.equal(result.discountAmount, 10000);
  assert.equal(result.finalEligibleAmount, 90000);
  assert.equal(result.protectedCommissionBaseAmount, 0);
});

test("rejects invalid discount percentages", () => {
  for (const discountPercent of [0, -1, 101, 20.5, NaN]) {
    expectDiscountRejected(100000, "INVALID_REWARD_TERMS", {
      ...loyaltyTerms,
      discountPercent,
    });
  }
});

test("rejects invalid maximum discounts", () => {
  for (const maximumDiscount of [0, -1, 40000.5, Infinity]) {
    expectDiscountRejected(100000, "INVALID_REWARD_TERMS", {
      ...loyaltyTerms,
      maximumDiscount,
    });
  }
});

test("rejects invalid minimum purchases", () => {
  for (const minimumPurchase of [0, -1, 60000.5]) {
    expectDiscountRejected(100000, "INVALID_REWARD_TERMS", {
      ...loyaltyTerms,
      minimumPurchase,
    });
  }
});

test("supports unprotected loyalty discount calculations", () => {
  const result = discount(100000, {
    ...loyaltyTerms,
    protectTechnicianCommissions: false,
  });

  assert.equal(result.discountAmount, 20000);
  assert.equal(result.finalEligibleAmount, 80000);
  assert.equal(result.protectedCommissionBaseAmount, 0);
});

test("rejects invalid purchase amounts", () => {
  for (const subtotal of [-1, 60000.5, NaN, Infinity, 2_147_483_648]) {
    expectDiscountRejected(subtotal, "INVALID_FINANCIAL_AMOUNT");
  }
});

test("rejects a calculated zero discount", () => {
  expectDiscountRejected(1, "INVALID_FINANCIAL_AMOUNT", {
    ...loyaltyTerms,
    discountPercent: 1,
    minimumPurchase: 1,
  });
});

test("preserves ordinary sales without discounts", () => {
  const result = financials({
    subtotal: 100000,
    regularDiscountTotal: 0,
    loyaltyDiscountTotal: 0,
    protectedCommissionBaseAmount: 0,
  });

  assert.equal(result.finalTotal, 100000);
  assert.equal(result.commissionBaseTotal, 100000);
  assert.equal(result.protectedCommissionBaseAmount, 0);
});

test("preserves existing regular discount behavior", () => {
  const result = financials({
    subtotal: 100000,
    regularDiscountTotal: 20000,
    loyaltyDiscountTotal: 0,
    protectedCommissionBaseAmount: 0,
  });

  assert.equal(result.finalTotal, 80000);
  assert.equal(result.commissionBaseTotal, 80000);
  assert.equal(result.protectedCommissionBaseAmount, 0);
});

test("protects technician production on loyalty sales", () => {
  const result = financials({
    subtotal: 100000,
    regularDiscountTotal: 0,
    loyaltyDiscountTotal: 20000,
    protectedCommissionBaseAmount: 20000,
  });

  assert.equal(result.finalTotal, 80000);
  assert.equal(result.commissionBaseTotal, 100000);
  assert.equal(result.protectedCommissionBaseAmount, 20000);
});

test("shares welcome discounts through the normal commission split", () => {
  const result = financials({
    subtotal: 100000,
    regularDiscountTotal: 0,
    loyaltyDiscountTotal: 10000,
    protectedCommissionBaseAmount: 0,
  });

  assert.equal(result.finalTotal, 90000);
  assert.equal(result.commissionBaseTotal, 90000);
  assert.equal(result.protectedCommissionBaseAmount, 0);
});

test("reconciles a capped loyalty discount", () => {
  const result = financials({
    subtotal: 300000,
    regularDiscountTotal: 0,
    loyaltyDiscountTotal: 40000,
    protectedCommissionBaseAmount: 40000,
  });

  assert.equal(result.finalTotal, 260000);
  assert.equal(result.commissionBaseTotal, 300000);

  assert.equal(
    result.commissionBaseTotal,
    result.finalTotal + result.protectedCommissionBaseAmount,
  );
});

test("rejects discount stacking", () => {
  expectFinancialsRejected(
    {
      subtotal: 100000,
      regularDiscountTotal: 10000,
      loyaltyDiscountTotal: 20000,
      protectedCommissionBaseAmount: 20000,
    },
    "DISCOUNT_STACKING_NOT_ALLOWED",
  );
});

test("rejects discounts exceeding the sale subtotal", () => {
  expectFinancialsRejected(
    {
      subtotal: 100000,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: 110000,
      protectedCommissionBaseAmount: 0,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects zero-value final sales", () => {
  expectFinancialsRejected(
    {
      subtotal: 100000,
      regularDiscountTotal: 100000,
      loyaltyDiscountTotal: 0,
      protectedCommissionBaseAmount: 0,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects negative financial amounts", () => {
  expectFinancialsRejected(
    {
      subtotal: 100000,
      regularDiscountTotal: -10000,
      loyaltyDiscountTotal: 0,
      protectedCommissionBaseAmount: 0,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects fractional financial amounts", () => {
  expectFinancialsRejected(
    {
      subtotal: 100000,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: 20000.5,
      protectedCommissionBaseAmount: 0,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects zero-value sale subtotals", () => {
  expectFinancialsRejected(
    {
      subtotal: 0,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: 0,
      protectedCommissionBaseAmount: 0,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects amounts exceeding PostgreSQL integer limits", () => {
  expectFinancialsRejected(
    {
      subtotal: 2_147_483_648,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: 0,
      protectedCommissionBaseAmount: 0,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("reconciles reward calculation with checkout totals", () => {
  const reward = discount(100000);

  const checkout = financials({
    subtotal: 100000,
    regularDiscountTotal: 0,
    loyaltyDiscountTotal: reward.discountAmount,
    protectedCommissionBaseAmount: reward.protectedCommissionBaseAmount,
  });

  assert.equal(checkout.finalTotal, reward.finalEligibleAmount);

  assert.equal(
    checkout.protectedCommissionBaseAmount,
    reward.protectedCommissionBaseAmount,
  );

  assert.equal(checkout.commissionBaseTotal, 100000);
});

test("splits the welcome discount equally at a 50 percent commission rate", () => {
  const reward = discount(100000, welcomeTerms);

  const checkout = financials({
    subtotal: 100000,
    regularDiscountTotal: 0,
    loyaltyDiscountTotal: reward.discountAmount,
    protectedCommissionBaseAmount: reward.protectedCommissionBaseAmount,
  });

  const technicianCommission = Math.round(checkout.commissionBaseTotal * 0.5);

  const salonRevenue = checkout.finalTotal - technicianCommission;

  assert.equal(technicianCommission, 45000);
  assert.equal(salonRevenue, 45000);

  assert.equal(50000 - technicianCommission, 5000);
  assert.equal(50000 - salonRevenue, 5000);
});

test("TEFF absorbs the entire milestone reward discount", () => {
  const reward = discount(100000, loyaltyTerms);

  const checkout = financials({
    subtotal: 100000,
    regularDiscountTotal: 0,
    loyaltyDiscountTotal: reward.discountAmount,
    protectedCommissionBaseAmount: reward.protectedCommissionBaseAmount,
  });

  const technicianCommission = Math.round(checkout.commissionBaseTotal * 0.5);

  const salonRevenue = checkout.finalTotal - technicianCommission;

  assert.equal(technicianCommission, 50000);
  assert.equal(salonRevenue, 30000);

  assert.equal(50000 - technicianCommission, 0);
  assert.equal(50000 - salonRevenue, 20000);
});

test("rejects protection exceeding the loyalty discount", () => {
  expectFinancialsRejected(
    {
      subtotal: 100000,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: 10000,
      protectedCommissionBaseAmount: 20000,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects protected commission amounts without loyalty discounts", () => {
  expectFinancialsRejected(
    {
      subtotal: 100000,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: 0,
      protectedCommissionBaseAmount: 10000,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects unsupported partial commission protection", () => {
  expectFinancialsRejected(
    {
      subtotal: 100000,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: 20000,
      protectedCommissionBaseAmount: 10000,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects negative protected commission amounts", () => {
  expectFinancialsRejected(
    {
      subtotal: 100000,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: 10000,
      protectedCommissionBaseAmount: -1000,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects fractional protected commission amounts", () => {
  expectFinancialsRejected(
    {
      subtotal: 100000,
      regularDiscountTotal: 0,
      loyaltyDiscountTotal: 10000,
      protectedCommissionBaseAmount: 1000.5,
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});
