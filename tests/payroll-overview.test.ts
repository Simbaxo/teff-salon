import { test } from "node:test";
import assert from "node:assert/strict";
import { payrollOverview, payrollGroup } from "../src/lib/payroll/overview";
const row = {
  payrollStatus: "REVIEWED" as const,
  netPay: 100000,
  totalEarned: 120000,
  outstandingPay: 60000,
  requiresReview: false,
};
test("A credit for one person never reduces another person's balance", () => {
  const totals = payrollOverview([row, { ...row, outstandingPay: -10000 }]);
  assert.equal(totals.pending, 60000);
  assert.equal(totals.excess, 10000);
  assert.equal(totals.recorded, 150000);
  assert.equal(totals.Revisar, 1);
  assert.equal(totals.net, 200000);
});
test("Zero balance and paid are distinct, conflicting data always needs review", () => {
  assert.equal(payrollGroup({ ...row, outstandingPay: 0 }), "Saldo cero");
  assert.equal(
    payrollGroup({ ...row, outstandingPay: 0, payrollStatus: "PAID" }),
    "Pagadas",
  );
  assert.equal(payrollGroup({ ...row, payrollStatus: "PAID" }), "Revisar");
  assert.equal(payrollGroup({ ...row, requiresReview: true }), "Revisar");
  assert.equal(payrollGroup(row), "Con saldo");
});
test("Empty periods start at zero", () =>
  assert.equal(payrollOverview([]).pending, 0));
