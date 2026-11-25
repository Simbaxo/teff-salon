import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LOYALTY_DEFAULTS,
  LOYALTY_PROGRAM_ID,
} from "../src/lib/loyalty/constants";

import {
  planLoyaltyHistoricalImport,
  type HistoricalSaleCandidate,
  type HistoricalImportInput,
  type HistoricalSkipReason,
} from "../src/lib/loyalty/historical-import";

import type {
  LoyaltyProgramConfig,
  LoyaltyFailureReason,
} from "../src/lib/loyalty/types";

const launchAt = new Date("2026-12-01T15:00:00.000Z");

const program: LoyaltyProgramConfig = {
  id: LOYALTY_PROGRAM_ID,
  ...LOYALTY_DEFAULTS,
  status: "DRAFT",
  launchedAt: null,
  pausedAt: null,
  historicalImportedAt: null,
  createdAt: launchAt,
  updatedAt: launchAt,
};

function sale(
  saleId: number,
  visitDate = "2026-11-15",
  amount = 60000,
  customerId = 10,
  changes: Partial<HistoricalSaleCandidate> = {},
): HistoricalSaleCandidate {
  return {
    saleId,
    customerId,
    visitDate,
    saleCompleted: true,
    hasIdentifiableCustomer: true,
    attributionAmbiguous: false,
    alreadyCredited: false,
    purchase: {
      items: [
        {
          itemId: saleId,
          itemType: "SERVICE",
          customerId,
          amount,
        },
      ],
      allocatedRegularDiscount: 0,
      allocatedLoyaltyDiscount: 0,
    },
    ...changes,
  };
}

function evaluate(
  candidates: HistoricalSaleCandidate[],
  changes: Partial<HistoricalImportInput> = {},
) {
  return planLoyaltyHistoricalImport({
    program,
    plannedLaunchAt: launchAt,
    candidates,
    existingVisits: [],
    ...changes,
  });
}

function preview(
  candidates: HistoricalSaleCandidate[],
  changes: Partial<HistoricalImportInput> = {},
) {
  const result = evaluate(candidates, changes);

  if (!result.success) {
    throw new Error(result.reason);
  }

  return result.data;
}

function expectSkipped(
  candidate: HistoricalSaleCandidate,
  reason: HistoricalSkipReason,
  requiresOwnerReview = false,
) {
  const result = preview([candidate]);

  assert.equal(result.stamps.length, 0);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].reason, reason);

  assert.equal(result.skipped[0].requiresOwnerReview, requiresOwnerReview);
}

function expectRejected(
  changes: Partial<HistoricalImportInput>,
  reason: LoyaltyFailureReason,
) {
  const result = evaluate([], changes);

  if (result.success) {
    throw new Error("Expected import rejection.");
  }

  assert.equal(result.reason, reason);
}

test("prepares a 30-day historical import window", () => {
  const result = preview([]);

  assert.equal(result.summary.windowStart, "2026-11-01");

  assert.equal(result.summary.windowEnd, "2026-12-01");
});

test("credits a qualifying historical visit", () => {
  const result = preview([sale(1)]);

  assert.equal(result.stamps.length, 1);
  assert.equal(result.stamps[0].qualifyingAmount, 60000);

  assert.equal(result.stamps[0].source, "HISTORICAL_IMPORT");
});

test("includes the first historical calendar day", () => {
  assert.equal(preview([sale(1, "2026-11-01")]).stamps.length, 1);
});

test("includes the day before launch", () => {
  assert.equal(preview([sale(1, "2026-11-30")]).stamps.length, 1);
});

test("excludes the launch day", () => {
  expectSkipped(sale(1, "2026-12-01"), "OUTSIDE_HISTORICAL_WINDOW");
});

test("excludes visits before the historical window", () => {
  expectSkipped(sale(1, "2026-10-31"), "OUTSIDE_HISTORICAL_WINDOW");
});

test("excludes incomplete sales", () => {
  expectSkipped(
    sale(1, "2026-11-15", 60000, 10, {
      saleCompleted: false,
    }),
    "SALE_NOT_COMPLETED",
  );
});

test("excludes anonymous customers", () => {
  expectSkipped(
    sale(1, "2026-11-15", 60000, 10, {
      customerId: null,
      hasIdentifiableCustomer: false,
    }),
    "CUSTOMER_NOT_IDENTIFIED",
  );
});

test("excludes shared walk-in customer profiles", () => {
  expectSkipped(
    sale(1, "2026-11-15", 60000, 10, {
      hasIdentifiableCustomer: false,
    }),
    "CUSTOMER_NOT_IDENTIFIED",
  );
});

test("flags ambiguous customer attribution", () => {
  expectSkipped(
    sale(1, "2026-11-15", 60000, 10, {
      attributionAmbiguous: true,
    }),
    "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
    true,
  );
});

test("counts ambiguous sales in the summary", () => {
  const result = preview([
    sale(1, "2026-11-15", 60000, 10, {
      attributionAmbiguous: true,
    }),
  ]);

  assert.equal(result.summary.ambiguousSales, 1);
});

test("excludes visits below the minimum purchase", () => {
  expectSkipped(sale(1, "2026-11-15", 59999), "MINIMUM_PURCHASE_NOT_MET");
});

test("accepts visits at the exact qualifying minimum", () => {
  assert.equal(preview([sale(1, "2026-11-15", 60000)]).stamps.length, 1);
});

test("evaluates historical purchases after regular discounts", () => {
  const candidate = sale(1);

  candidate.purchase.allocatedRegularDiscount = 10000;

  expectSkipped(candidate, "MINIMUM_PURCHASE_NOT_MET");
});

test("excludes historical tips from qualifying revenue", () => {
  const candidate = sale(1, "2026-11-15", 50000);

  candidate.purchase.items = [
    ...candidate.purchase.items,
    {
      itemId: 2,
      itemType: "TIP",
      customerId: 10,
      amount: 10000,
    },
  ];

  expectSkipped(candidate, "MINIMUM_PURCHASE_NOT_MET");
});

test("rejects unexpected historical loyalty discounts", () => {
  const candidate = sale(1);

  candidate.purchase.allocatedLoyaltyDiscount = 1000;

  expectSkipped(candidate, "INVALID_FINANCIAL_AMOUNT", true);
});

test("skips previously credited sales", () => {
  expectSkipped(
    sale(1, "2026-11-15", 60000, 10, {
      alreadyCredited: true,
    }),
    "ALREADY_CREDITED",
  );
});

test("flags duplicate sale input records", () => {
  const result = preview([sale(1), sale(1)]);

  assert.equal(result.stamps.length, 0);
  assert.equal(result.skipped.length, 2);

  assert.ok(
    result.skipped.every(
      (entry) => entry.reason === "DUPLICATE_SALE" && entry.requiresOwnerReview,
    ),
  );
});

test("enforces one stamp per customer per day", () => {
  const result = preview([sale(1), sale(2)]);

  assert.equal(result.stamps.length, 1);

  assert.equal(result.skipped[0].reason, "DAILY_STAMP_LIMIT");
});

test("deterministically selects the lowest qualifying sale ID", () => {
  const result = preview([sale(3), sale(1), sale(2)]);

  assert.equal(result.stamps[0].saleId, 1);
});

test("allows different customers to earn stamps on the same day", () => {
  const result = preview([
    sale(1, "2026-11-15", 60000, 10),
    sale(2, "2026-11-15", 60000, 20),
  ]);

  assert.equal(result.stamps.length, 2);
});

test("does not duplicate existing credited visit dates", () => {
  const result = preview([sale(1)], {
    existingVisits: [
      {
        customerId: 10,
        visitDate: "2026-11-15",
      },
    ],
  });

  assert.equal(result.stamps.length, 0);

  assert.equal(result.skipped[0].reason, "DAILY_STAMP_LIMIT");
});

test("calculates one potential reward from five visits", () => {
  const result = preview(
    Array.from({ length: 5 }, (_, index) =>
      sale(index + 1, `2026-11-0${index + 1}`),
    ),
  );

  assert.equal(result.summary.qualifyingVisits, 5);
  assert.equal(result.summary.potentialRewards, 1);
  assert.equal(result.customers[0].remainingStamps, 0);
});

test("calculates remaining stamps after a potential reward", () => {
  const result = preview(
    Array.from({ length: 7 }, (_, index) =>
      sale(index + 1, `2026-11-0${index + 1}`),
    ),
  );

  assert.equal(result.summary.potentialRewards, 1);
  assert.equal(result.customers[0].remainingStamps, 2);
});

test("supports multiple accumulated potential rewards", () => {
  const result = preview(
    Array.from({ length: 12 }, (_, index) =>
      sale(index + 1, `2026-11-${String(index + 1).padStart(2, "0")}`),
    ),
  );

  assert.equal(result.summary.potentialRewards, 2);
  assert.equal(result.customers[0].remainingStamps, 2);
});

test("does not combine different customers' stamps", () => {
  const result = preview([
    sale(1, "2026-11-01", 60000, 10),
    sale(2, "2026-11-02", 60000, 10),
    sale(3, "2026-11-03", 60000, 10),
    sale(4, "2026-11-01", 60000, 20),
    sale(5, "2026-11-02", 60000, 20),
  ]);

  assert.equal(result.summary.qualifyingVisits, 5);
  assert.equal(result.summary.potentialRewards, 0);
});

test("generates deterministic historical stamp keys", () => {
  const result = preview([sale(1)]);

  assert.equal(
    result.stamps[0].idempotencyKey,
    "loyalty-stamp:historical:10:1",
  );
});

test("preserves the program version and purchase minimum", () => {
  const result = preview([sale(1)], {
    program: {
      ...program,
      version: 2,
      minimumQualifyingPurchase: 50000,
    },
  });

  assert.equal(result.stamps[0].programVersion, 2);

  assert.equal(result.stamps[0].minimumQualifyingPurchase, 50000);
});

test("requires OWNER approval for every import plan", () => {
  assert.equal(preview([sale(1)]).requiresOwnerApproval, true);
});

test("rejects historical import after activation", () => {
  expectRejected(
    {
      program: {
        ...program,
        status: "ACTIVE",
      },
    },
    "PROGRAM_INACTIVE",
  );
});

test("rejects historical import while paused", () => {
  expectRejected(
    {
      program: {
        ...program,
        status: "PAUSED",
      },
    },
    "PROGRAM_INACTIVE",
  );
});

test("rejects an already completed historical import", () => {
  expectRejected(
    {
      program: {
        ...program,
        historicalImportedAt: launchAt,
      },
    },
    "SALE_ALREADY_PROCESSED",
  );
});

test("rejects invalid program configuration", () => {
  expectRejected(
    {
      program: {
        ...program,
        stampsRequired: 0,
      },
    },
    "PROGRAM_NOT_CONFIGURED",
  );
});

test("rejects an invalid planned launch date", () => {
  expectRejected(
    {
      plannedLaunchAt: new Date("invalid"),
    },
    "CUSTOMER_NOT_ELIGIBLE",
  );
});

test("supports disabling historical lookback", () => {
  const result = preview([sale(1)], {
    program: {
      ...program,
      historicalLookbackDays: 0,
    },
  });

  assert.equal(result.stamps.length, 0);
});

test("flags invalid historical visit dates", () => {
  expectSkipped(sale(1, "2026-11-31"), "INVALID_VISIT_DATE", true);
});

test("flags invalid financial amounts", () => {
  expectSkipped(
    sale(1, "2026-11-15", -60000),
    "INVALID_FINANCIAL_AMOUNT",
    true,
  );
});

test("does not mutate the original historical sale records", () => {
  const candidates = [sale(2, "2026-11-20"), sale(1, "2026-11-10")];

  const original = JSON.stringify(candidates);

  preview(candidates);

  assert.equal(JSON.stringify(candidates), original);
});

test("reconciles evaluated and skipped historical visits", () => {
  const result = preview([sale(1), sale(2), sale(3, "2026-11-16", 35000)]);

  assert.equal(result.summary.salesEvaluated, 3);
  assert.equal(result.summary.qualifyingVisits, 1);
  assert.equal(result.summary.skippedVisits, 2);

  assert.equal(
    result.summary.salesEvaluated,
    result.summary.qualifyingVisits + result.summary.skippedVisits,
  );
});
