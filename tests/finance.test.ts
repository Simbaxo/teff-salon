import test from "node:test";
import assert from "node:assert/strict";
import {
  income,
  cashFlow,
  validLimits,
  validMonth,
  breakEven,
} from "../src/lib/expenses/finance";
test("valid month and budget keys, zero is an explicit limit", () => {
  assert.ok(validMonth("2026-12"));
  assert.ok(!validMonth("2026-13"));
  const ids = new Set([1]);
  assert.ok(validLimits({ "1": 0 }, ids));
  for (const bad of [
    null,
    [],
    { "2": 0 },
    { "1": -1 },
    { "1": 1.5 },
    { "1": "1" },
    { "01": 1 },
    { "1": 1e15 },
  ])
    assert.ok(!validLimits(bad, ids));
});
test("sales reconcile direct cash tips and Bold surcharge separately in Bogotá", () => {
  const base = {
    id: 1,
    createdAt: new Date("2027-01-01T04:59:59Z"),
    finalTotal: 100000,
    discountTotal: 5000,
    saleAppointments: [{ appointment: { customerId: 4 } }],
    tips: [
      { amount: 10000, paymentMethod: "CASH" },
      { amount: 5000, paymentMethod: "TRANSFER" },
    ],
    payments: [
      { amount: 100000, paymentMethod: "BOLD", processingFee: 5000 },
      { amount: 5000, paymentMethod: "TRANSFER", processingFee: 0 },
    ],
  };
  const a = income([base]);
  assert.equal(a.difference, 0);
  assert.equal(a.fees, 5000);
  assert.equal(a.days["2026-12-31"], 100000);
  const b = income([
    { ...base, finalTotal: 99000 },
    { ...base, id: 2, finalTotal: 101000 },
  ]);
  assert.equal(b.customers, 1);
  assert.equal(b.difference, 0);
  assert.deepEqual(b.exceptions, [
    { id: 1, difference: 1000 },
    { id: 2, difference: -1000 },
  ]);
});
test("cash flow uses recorded payments once", () =>
  assert.equal(cashFlow(100, 35, 70, 10).net, -15));
test("break-even rounds up and rejects impossible scenarios", () => {
  assert.deepEqual(breakEven(5300000, 50, 0, 30), {
    monthly: 10600000,
    daily: 353334,
  });
  assert.deepEqual(breakEven(100, 50, 20, 3), { monthly: 334, daily: 112 });
  assert.equal(breakEven(100, 90, 10, 30), null);
  assert.equal(breakEven(100, 50, 0, 0), null);
});
