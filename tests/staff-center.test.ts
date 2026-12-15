import test from "node:test";
import assert from "node:assert/strict";
import {
  parseDay,
  remaining,
  reminderDays,
  until,
} from "../src/lib/employees/center";
import { applyRate, pricedCommissions } from "../src/lib/employees/rates";
import { matches } from "../src/app/admin/employees/directory";
import { weeklySalaryDetails } from "../src/lib/payroll/fixed-weekly-salary";
import type { Prisma } from "../src/generated/prisma/client";
test("Search matches names, specialties and services without accents", () => {
  const e = {
    id: 1,
    name: "María José",
    active: true,
    isBookable: true,
    compensationType: "COMMISSION" as const,
    employeeServices: [
      { service: { category: "NAILS", nameEs: "Manicura Gel" } },
    ],
  };
  for (const s of ["maria jose", "unas", "GEL"]) assert.ok(matches(e, s));
  assert.equal(matches(e, "Laminado"), false);
});
test("Calendar dates stay exact over month boundaries", () => {
  assert.throws(() => parseDay("2027-02-29"));
  assert.equal(until("2027-01-01", "2026-12-31"), 1);
  assert.deepEqual(reminderDays, [30, 15, 7]);
});
test("Only approved vacation consumes the allocation", () => {
  const vacation = { kind: "Vacaciones", days: 3, status: "APPROVED" };
  assert.equal(
    remaining(10, [
      vacation,
      { ...vacation, status: "PENDING" },
      { ...vacation, status: "CANCELLED" },
      { ...vacation, kind: "Permiso no remunerado" },
    ]),
    7,
  );
});
const row = {
  employeeId: 1,
  commissionBase: 60000,
  commissionRate: 50,
  commissionAmount: 30000,
};
test("Rate changes do not mutate original commissions or Rewards bases", () => {
  assert.equal(applyRate(row, 45).commissionAmount, 27000);
  assert.equal(row.commissionAmount, 30000);
  assert.equal(applyRate(row, 60).commissionBase, row.commissionBase);
  for (const n of [0, 101, 1.5, NaN]) assert.throws(() => applyRate(row, n));
});
test("Shared sale honors individual rates for the service week and falls back to 50%", async () => {
  const week = parseDay("2027-01-04");
  const tx = {
    commissionPlan: {
      findMany: async ({
        where,
      }: {
        where: { effectiveWeek: { lte: Date } };
      }) => {
        assert.equal(where.effectiveWeek.lte, week);
        return [{ employeeId: 1, rate: 40 }];
      },
    },
  } as unknown as Prisma.TransactionClient;
  const rows = await pricedCommissions(
    tx,
    [row, { ...row, employeeId: 2 }],
    week,
  );
  assert.deepEqual(
    rows.map((c) => c.commissionAmount),
    [24000, 30000],
  );
});
test("A salary plan uses basic pay for deductions and preserves the prior week", () => {
  const employee = {
    compensationType: "FIXED_WEEKLY" as const,
    weeklySalary: 466667,
    salaryStartDate: new Date("2026-12-14T05:00Z"),
  };
  assert.equal(
    weeklySalaryDetails(
      { ...employee, weeklySalaryPlans: [] },
      parseDay("2026-12-21"),
    ).salaryTotal,
    466667,
  );
  const changed = weeklySalaryDetails(
    {
      ...employee,
      weeklySalaryPlans: [{ basicSalary: 420000, transportAllowance: 60000 }],
    },
    parseDay("2027-01-04"),
  );
  assert.equal(changed.salaryTotal, 480000);
  assert.equal(changed.healthDeduction, 16800);
  assert.equal(changed.pensionDeduction, 16800);
});
