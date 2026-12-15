import test from "node:test";
import assert from "node:assert/strict";
import { selection, summary, type Records } from "../src/lib/admin/summary";
import { allocateWeeklySalaryToMonth } from "../src/lib/expenses/allocate-weekly-salary";
const today = "2026-12-14";
const day = { from: today, to: today };
const empty: Records = { weeks: [], sales: [], expenses: [] };
test("month to date compares an equal number of preceding days", () => {
  assert.deepEqual(selection(today, {}).previous, {
    from: "2026-11-17",
    to: "2026-11-30",
  });
  assert.deepEqual(selection(today, { period: "week" }).current, day);
  assert.equal(
    selection("2024-12-31", { period: "year" }).current.from,
    "2024-01-01",
  );
});
test("rejects invalid, reversed, future or excessively long custom ranges", () => {
  for (const [from, to] of [
    ["2026-02-29", today],
    [today, "2026-12-01"],
    [today, "2027-01-01"],
    ["2025-01-01", today],
  ])
    assert.ok(selection(today, { period: "custom", from, to }).invalid);
});
test("Medellín midnight, tips, fees, repeat profiles and approved expenses", () => {
  const sale = {
    createdAt: new Date("2026-12-14T05:00Z"),
    discountTotal: 0,
    finalTotal: 100000,
    commissions: [{ commissionAmount: 50000 }],
    saleAppointments: [{ appointment: { customerId: 1 } }],
    tips: [
      { paymentMethod: "TRANSFER", amount: 20000 },
      { paymentMethod: "CASH", amount: 5000 },
    ],
    payments: [
      { paymentMethod: "BOLD", amount: 100000, processingFee: 5000 },
      { paymentMethod: "TRANSFER", amount: 20000, processingFee: 0 },
    ],
  };
  const r = summary(day, {
    ...empty,
    sales: [
      sale,
      { ...sale, createdAt: new Date("2026-12-15T04:59Z") },
      { ...sale, createdAt: new Date("2026-12-14T04:59Z") },
    ],
    expenses: [{ expenseDate: new Date(today), amount: 20000 }],
  });
  assert.deepEqual(
    [
      r.count,
      r.customers,
      r.average,
      r.sales,
      r.fees,
      r.difference,
      r.estimatedProfit,
      r.missing,
    ],
    [2, 1, 100000, 200000, 10000, 0, 80000, 1],
  );
  const mismatch = summary(day, {
    ...empty,
    sales: [119999, 120001].map((amount) => ({
      ...sale,
      payments: [{ paymentMethod: "TRANSFER", amount, processingFee: 0 }],
    })),
  });
  assert.equal(mismatch.difference, 0);
  assert.equal(mismatch.unbalanced, 2);
});
test("weekly salary and bonus match Finanzas across the month boundary", () => {
  const startDate = new Date("2026-11-30");
  const weeks = [
    {
      startDate,
      status: "DRAFT",
      entries: [{ status: "DRAFT", salaryTotal: 466667, bonusesTotal: 50000 }],
    },
  ];
  const r = summary(
    { from: "2026-12-01", to: "2026-12-06" },
    { ...empty, weeks },
  );
  for (const [k, v] of [
    ["fixedSalaries", 466667],
    ["payrollBonuses", 50000],
  ] as const)
    assert.equal(
      r[k],
      allocateWeeklySalaryToMonth(
        { weekStart: startDate, salaryTotal: v },
        "2026-12",
      ),
    );
  assert.equal(
    r.points.reduce((s, p) => s + p.profit, 0),
    r.estimatedProfit,
  );
  assert.equal(r.drafts, 1);
});
test("empty year retains all month labels without phantom revenue", () => {
  const r = summary({ from: "2026-01-01", to: today }, empty);
  assert.equal(r.points.length, 12);
  assert.equal(r.average, 0);
  assert.equal(r.estimatedProfit, 0);
});
