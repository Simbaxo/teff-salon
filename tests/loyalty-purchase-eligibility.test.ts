import assert from "node:assert/strict";
import { test } from "node:test";

import {
  calculateLoyaltyPurchase,
  isLoyaltyEligibleItem,
  meetsLoyaltyPurchaseMinimum,
  type LoyaltyPurchaseInput,
} from "../src/lib/loyalty/purchase-eligibility";

import type {
  LoyaltyPurchaseItem,
  LoyaltyFailureReason,
} from "../src/lib/loyalty/types";

function item(
  itemType: string,
  amount: number,
  customerId: number | null = 1,
): LoyaltyPurchaseItem {
  return {
    itemId: 1,
    itemType,
    amount,
    customerId,
  };
}

function purchase(
  items: LoyaltyPurchaseItem[],
  changes: Partial<LoyaltyPurchaseInput> = {},
) {
  return calculateLoyaltyPurchase({
    customerId: 1,
    items,
    allocatedRegularDiscount: 0,
    allocatedLoyaltyDiscount: 0,
    ...changes,
  });
}

function expectAmount(
  items: LoyaltyPurchaseItem[],
  expected: number,
  changes: Partial<LoyaltyPurchaseInput> = {},
) {
  const result = purchase(items, changes);

  if (!result.success) {
    throw new Error(result.reason);
  }

  assert.equal(result.data.finalEligibleAmount, expected);

  return result.data;
}

function expectRejected(
  items: LoyaltyPurchaseItem[],
  reason: LoyaltyFailureReason,
  changes: Partial<LoyaltyPurchaseInput> = {},
) {
  const result = purchase(items, changes);

  assert.equal(result.success, false);

  if (result.success) {
    throw new Error("Expected purchase rejection.");
  }

  assert.equal(result.reason, reason);
}

test("recognizes eligible services", () => {
  assert.equal(isLoyaltyEligibleItem("SERVICE"), true);
});

test("recognizes eligible add-ons", () => {
  assert.equal(isLoyaltyEligibleItem("ADDON"), true);
});

test("excludes non-service purchase types", () => {
  for (const type of [
    "TIP",
    "PRODUCT",
    "GIFT_CARD",
    "CANCELLATION_FEE",
    "PROCESSING_FEE",
    "UNKNOWN",
  ]) {
    assert.equal(isLoyaltyEligibleItem(type), false);
  }
});

test("calculates an eligible manicure", () => {
  expectAmount([item("SERVICE", 60000)], 60000);
});

test("combines services and add-ons", () => {
  expectAmount([item("SERVICE", 50000), item("ADDON", 10000)], 60000);
});

test("excludes customer tips", () => {
  const result = expectAmount(
    [item("SERVICE", 50000), item("TIP", 10000)],
    50000,
  );

  assert.equal(result.excludedSubtotal, 10000);
});

test("excludes retail products", () => {
  expectAmount([item("SERVICE", 50000), item("PRODUCT", 30000)], 50000);
});

test("excludes gift card purchases", () => {
  expectAmount([item("SERVICE", 60000), item("GIFT_CARD", 100000)], 60000);
});

test("excludes cancellation fees", () => {
  expectAmount(
    [item("SERVICE", 35000), item("CANCELLATION_FEE", 25000)],
    35000,
  );
});

test("excludes payment processing fees", () => {
  expectAmount([item("SERVICE", 60000), item("PROCESSING_FEE", 5000)], 60000);
});

test("subtracts regular discounts", () => {
  expectAmount([item("SERVICE", 100000)], 90000, {
    allocatedRegularDiscount: 10000,
  });
});

test("subtracts loyalty discounts", () => {
  expectAmount([item("SERVICE", 100000)], 80000, {
    allocatedLoyaltyDiscount: 20000,
  });
});

test("calculates a discounted welcome purchase", () => {
  expectAmount([item("SERVICE", 60000)], 54000, {
    allocatedLoyaltyDiscount: 6000,
  });
});

test("uses customer-specific purchase attribution", () => {
  expectAmount([item("SERVICE", 60000, 1), item("SERVICE", 35000, 2)], 60000);
});

test("excludes another customer's add-ons", () => {
  expectAmount([item("SERVICE", 50000, 1), item("ADDON", 20000, 2)], 50000);
});

test("rejects ambiguous service attribution", () => {
  expectRejected(
    [item("SERVICE", 60000), item("SERVICE", 35000, null)],
    "CUSTOMER_ATTRIBUTION_AMBIGUOUS",
  );
});

test("rejects ambiguous add-on attribution", () => {
  expectRejected(
    [item("SERVICE", 60000), item("ADDON", 10000, null)],
    "CUSTOMER_ATTRIBUTION_AMBIGUOUS",
  );
});

test("ignores unattributed excluded items", () => {
  expectAmount([item("SERVICE", 60000), item("TIP", 10000, null)], 60000);
});

test("rejects purchases without eligible items", () => {
  expectRejected([item("PRODUCT", 100000)], "NO_ELIGIBLE_ITEMS");
});

test("rejects empty purchases", () => {
  expectRejected([], "NO_ELIGIBLE_ITEMS");
});

test("rejects purchases belonging only to other customers", () => {
  expectRejected([item("SERVICE", 100000, 2)], "NO_ELIGIBLE_ITEMS");
});

test("rejects invalid customer identifiers", () => {
  expectRejected([item("SERVICE", 60000)], "CUSTOMER_NOT_ELIGIBLE", {
    customerId: 0,
  });
});

test("rejects invalid item customer identifiers", () => {
  expectRejected(
    [item("SERVICE", 60000, -1)],
    "CUSTOMER_ATTRIBUTION_AMBIGUOUS",
  );
});

test("rejects negative purchase amounts", () => {
  expectRejected([item("SERVICE", -60000)], "INVALID_FINANCIAL_AMOUNT");
});

test("rejects fractional purchase amounts", () => {
  expectRejected([item("SERVICE", 60000.5)], "INVALID_FINANCIAL_AMOUNT");
});

test("rejects nonfinite purchase amounts", () => {
  for (const amount of [NaN, Infinity]) {
    expectRejected([item("SERVICE", amount)], "INVALID_FINANCIAL_AMOUNT");
  }
});

test("rejects negative discounts", () => {
  expectRejected([item("SERVICE", 60000)], "INVALID_FINANCIAL_AMOUNT", {
    allocatedRegularDiscount: -1000,
  });
});

test("rejects fractional discounts", () => {
  expectRejected([item("SERVICE", 60000)], "INVALID_FINANCIAL_AMOUNT", {
    allocatedLoyaltyDiscount: 1000.5,
  });
});

test("rejects discounts exceeding eligible spending", () => {
  expectRejected([item("SERVICE", 60000)], "INVALID_FINANCIAL_AMOUNT", {
    allocatedLoyaltyDiscount: 70000,
  });
});

test("handles a fully discounted eligible subtotal", () => {
  expectAmount([item("SERVICE", 60000)], 0, {
    allocatedRegularDiscount: 60000,
  });
});

test("rejects amounts exceeding database limits", () => {
  expectRejected([item("SERVICE", 2_147_483_648)], "INVALID_FINANCIAL_AMOUNT");
});

test("rejects subtotal overflow", () => {
  expectRejected(
    [item("SERVICE", 2_147_483_647), item("ADDON", 1)],
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("accepts purchases at the exact minimum", () => {
  assert.equal(meetsLoyaltyPurchaseMinimum(60000, 60000), true);
});

test("rejects purchases below the minimum", () => {
  assert.equal(meetsLoyaltyPurchaseMinimum(59999, 60000), false);
});

test("accepts purchases above the minimum", () => {
  assert.equal(meetsLoyaltyPurchaseMinimum(80000, 60000), true);
});

test("uses configurable qualifying purchase minimums", () => {
  assert.equal(meetsLoyaltyPurchaseMinimum(70000, 80000), false);

  assert.equal(meetsLoyaltyPurchaseMinimum(80000, 80000), true);
});

test("rejects invalid qualifying minimums", () => {
  for (const minimum of [0, -1, 60000.5, NaN]) {
    assert.equal(meetsLoyaltyPurchaseMinimum(60000, minimum), false);
  }
});

test("rejects invalid final qualifying amounts", () => {
  for (const amount of [-1, 60000.5, Infinity]) {
    assert.equal(meetsLoyaltyPurchaseMinimum(amount, 60000), false);
  }
});

test("evaluates the minimum after discounts", () => {
  const result = expectAmount([item("SERVICE", 75000)], 60000, {
    allocatedLoyaltyDiscount: 15000,
  });

  assert.equal(
    meetsLoyaltyPurchaseMinimum(result.finalEligibleAmount, 60000),
    true,
  );
});
