import assert from "node:assert/strict";
import { test } from "node:test";

import {
  evaluateHistoricalSaleEvidence,
  fingerprintHistoricalSale,
  type HistoricalSaleEvidenceInput,
  type HistoricalEvidenceFailureReason,
} from "../src/lib/loyalty/historical-sale-evidence";

function sale(
  changes: Partial<HistoricalSaleEvidenceInput> = {},
): HistoricalSaleEvidenceInput {
  return {
    id: 100,

    subtotal: 120000,
    discountTotal: 20000,
    finalTotal: 100000,

    createdAt: new Date("2026-11-20T20:00:00.000Z"),

    appointments: [
      {
        id: 10,
        customerId: 20,

        customer: {
          id: 20,
          name: "Historical Test Customer",
          phone: "+573000000001",
        },

        visitDate: "2026-11-15",
        startTime: "10:00",
        status: "COMPLETED",
      },
    ],

    lineItems: [
      {
        id: 1,
        itemType: "SERVICE",
        unitPrice: 60000,
        appointmentId: 10,
      },
      {
        id: 2,
        itemType: "SERVICE",
        unitPrice: 60000,
        appointmentId: 10,
      },
    ],

    payments: [
      {
        id: 1,
        amount: 100000,
      },
    ],

    hasLoyaltyRedemption: false,
    alreadyCredited: false,
    hasPendingReview: false,
    hasCorrectionEvidence: false,

    ...changes,
  };
}

function expectRejected(
  input: HistoricalSaleEvidenceInput,
  reason: HistoricalEvidenceFailureReason,
  requiresOwnerReview = true,
) {
  const result = evaluateHistoricalSaleEvidence(input);

  assert.equal(result.success, false);

  if (result.success) {
    throw new Error("Expected historical evidence rejection.");
  }

  assert.equal(result.reason, reason);

  assert.equal(result.requiresOwnerReview, requiresOwnerReview);
}

test("accepts reconciled historical sale evidence", () => {
  const result = evaluateHistoricalSaleEvidence(sale());

  if (!result.success) {
    assert.fail(result.reason);
  }

  assert.equal(result.success, true);

  assert.equal(result.candidate.customerId, 20);

  assert.equal(result.candidate.purchase.allocatedRegularDiscount, 20000);

  assert.equal(result.candidate.purchase.allocatedLoyaltyDiscount, 0);

  assert.equal(result.sourceFingerprint.length, 64);
});

test("uses the appointment date instead of sale creation date", () => {
  const result = evaluateHistoricalSaleEvidence(sale());

  if (!result.success) {
    assert.fail(result.reason);
  }

  assert.equal(result.success, true);

  assert.equal(result.candidate.visitDate, "2026-11-15");

  assert.equal(result.visitedAt.toISOString(), "2026-11-15T15:00:00.000Z");
});

test("accepts multiple appointments for the same customer", () => {
  const input = sale();

  const first = input.appointments[0];

  const result = evaluateHistoricalSaleEvidence({
    ...input,

    appointments: [
      first,
      {
        ...first,
        id: 11,
        startTime: "11:00",
      },
    ],

    lineItems: [
      input.lineItems[0],
      {
        ...input.lineItems[1],
        appointmentId: 11,
      },
    ],
  });

  assert.equal(result.success, true);
});

test("accepts split payments", () => {
  const result = evaluateHistoricalSaleEvidence(
    sale({
      payments: [
        { id: 1, amount: 40000 },
        { id: 2, amount: 60000 },
      ],
    }),
  );

  assert.equal(result.success, true);
});

test("accepts legacy line items for a single identified customer", () => {
  const input = sale();

  const result = evaluateHistoricalSaleEvidence({
    ...input,

    lineItems: input.lineItems.map((item) => ({
      ...item,
      appointmentId: null,
    })),
  });

  assert.equal(result.success, true);
});

test("rejects invalid sale identifiers", () => {
  expectRejected(sale({ id: 0 }), "INVALID_SALE_ID");
});

test("rejects sales without appointments", () => {
  expectRejected(sale({ appointments: [] }), "NO_APPOINTMENTS");
});

test("rejects incomplete appointments", () => {
  const input = sale();

  expectRejected(
    {
      ...input,

      appointments: [
        {
          ...input.appointments[0],
          status: "CANCELLED",
        },
      ],
    },
    "SALE_NOT_COMPLETED",
  );
});

test("rejects unidentified customers", () => {
  const input = sale();

  expectRejected(
    {
      ...input,

      appointments: [
        {
          ...input.appointments[0],

          customer: {
            ...input.appointments[0].customer,
            phone: null,
          },
        },
      ],
    },
    "CUSTOMER_NOT_IDENTIFIED",
  );
});

test("rejects multiple customers sharing one sale", () => {
  const input = sale();

  expectRejected(
    {
      ...input,

      appointments: [
        input.appointments[0],
        {
          ...input.appointments[0],

          id: 11,
          customerId: 21,

          customer: {
            id: 21,
            name: "Second Customer",
            phone: "+573000000002",
          },
        },
      ],
    },
    "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
  );
});

test("rejects conflicting historical visit dates", () => {
  const input = sale();

  expectRejected(
    {
      ...input,

      appointments: [
        input.appointments[0],
        {
          ...input.appointments[0],

          id: 11,
          visitDate: "2026-11-16",
        },
      ],
    },
    "AMBIGUOUS_VISIT_DATE",
  );
});

test("rejects invalid appointment calendar dates", () => {
  const input = sale();

  expectRejected(
    {
      ...input,

      appointments: [
        {
          ...input.appointments[0],
          visitDate: "2026-11-31",
        },
      ],
    },
    "INVALID_VISIT_DATE",
  );
});

test("rejects invalid appointment start times", () => {
  const input = sale();

  expectRejected(
    {
      ...input,

      appointments: [
        {
          ...input.appointments[0],
          startTime: "25:00",
        },
      ],
    },
    "INVALID_VISIT_DATE",
  );
});

test("rejects inconsistent sale totals", () => {
  expectRejected(sale({ finalTotal: 90000 }), "INVALID_FINANCIAL_AMOUNT");
});

test("rejects negative financial values", () => {
  expectRejected(sale({ discountTotal: -1000 }), "INVALID_FINANCIAL_AMOUNT");
});

test("rejects sales without line items", () => {
  expectRejected(sale({ lineItems: [] }), "NO_ELIGIBLE_ITEMS");
});

test("rejects unsupported item types", () => {
  const input = sale();

  expectRejected(
    {
      ...input,

      lineItems: [
        input.lineItems[0],
        {
          ...input.lineItems[1],
          itemType: "TIP",
        },
      ],
    },
    "UNSUPPORTED_ITEM_TYPE",
  );
});

test("rejects line items that do not reconcile", () => {
  const input = sale();

  expectRejected(
    {
      ...input,

      lineItems: [
        input.lineItems[0],
        {
          ...input.lineItems[1],
          unitPrice: 50000,
        },
      ],
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects duplicate line item identifiers", () => {
  const input = sale();

  expectRejected(
    {
      ...input,

      lineItems: [
        input.lineItems[0],
        {
          ...input.lineItems[1],
          id: input.lineItems[0].id,
        },
      ],
    },
    "INVALID_FINANCIAL_AMOUNT",
  );
});

test("rejects inconsistent payment totals", () => {
  expectRejected(
    sale({
      payments: [{ id: 1, amount: 90000 }],
    }),
    "PAYMENT_MISMATCH",
  );
});

test("rejects attribution to unrelated appointments", () => {
  const input = sale();

  expectRejected(
    {
      ...input,

      lineItems: [
        input.lineItems[0],
        {
          ...input.lineItems[1],
          appointmentId: 999,
        },
      ],
    },
    "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
  );
});

test("rejects historical loyalty redemptions", () => {
  expectRejected(
    sale({ hasLoyaltyRedemption: true }),
    "UNEXPECTED_LOYALTY_REDEMPTION",
  );
});

test("excludes previously credited sales", () => {
  expectRejected(sale({ alreadyCredited: true }), "ALREADY_CREDITED", false);
});

test("blocks pending administrative reviews", () => {
  expectRejected(
    sale({ hasPendingReview: true }),
    "PENDING_ADMINISTRATIVE_REVIEW",
  );
});

test("blocks corrected purchases", () => {
  expectRejected(sale({ hasCorrectionEvidence: true }), "CORRECTED_PURCHASE");
});

test("generates deterministic SHA-256 fingerprints", () => {
  const first = fingerprintHistoricalSale(sale());

  const second = fingerprintHistoricalSale(sale());

  assert.equal(first, second);

  assert.match(first, /^[a-f0-9]{64}$/);
});

test("fingerprint is independent of line item and payment order", () => {
  const input = sale({
    payments: [
      { id: 1, amount: 40000 },
      { id: 2, amount: 60000 },
    ],
  });

  const reordered = {
    ...input,

    lineItems: [...input.lineItems].reverse(),

    payments: [...input.payments].reverse(),
  };

  assert.equal(
    fingerprintHistoricalSale(input),
    fingerprintHistoricalSale(reordered),
  );
});

test("fingerprint detects financial corrections", () => {
  const original = sale();

  const corrected = sale({
    discountTotal: 30000,
    finalTotal: 90000,

    payments: [{ id: 1, amount: 90000 }],
  });

  assert.notEqual(
    fingerprintHistoricalSale(original),
    fingerprintHistoricalSale(corrected),
  );
});

test("fingerprint detects customer attribution changes", () => {
  const input = sale();

  const changed = {
    ...input,

    appointments: [
      {
        ...input.appointments[0],

        customerId: 21,

        customer: {
          id: 21,
          name: "Second Customer",
          phone: "+573000000002",
        },
      },
    ],
  };

  assert.notEqual(
    fingerprintHistoricalSale(input),
    fingerprintHistoricalSale(changed),
  );
});

test("fingerprint excludes customer names and phone numbers", () => {
  const input = sale();

  const changed = {
    ...input,

    appointments: [
      {
        ...input.appointments[0],

        customer: {
          ...input.appointments[0].customer,

          name: "Updated Customer Name",
          phone: "+573000000099",
        },
      },
    ],
  };

  assert.equal(
    fingerprintHistoricalSale(input),
    fingerprintHistoricalSale(changed),
  );
});

test("evaluator does not mutate historical sale evidence", () => {
  const input = sale();

  const original = JSON.stringify(input);

  evaluateHistoricalSaleEvidence(input);

  assert.equal(JSON.stringify(input), original);
});
