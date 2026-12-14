import { test } from "node:test";
import assert from "node:assert/strict";
import {
  monday,
  summarize,
  normalize,
  validDate,
} from "../src/lib/sales/report";
import { checklist } from "../src/lib/sales/checklist";
import { byTechnician } from "../src/app/sales/Weekly";
import type { WeeklyAuditResponse } from "../src/app/sales/weekly-types";
test("service weeks run Monday through Sunday across years", () => {
  assert.equal(monday("2027-01-03"), "2026-12-28");
  assert.equal(monday("2027-01-04"), "2027-01-04");
  assert.equal(validDate("2026-02-29"), false);
  assert.equal(normalize(" María JOSÉ "), "maria jose");
});
test("group checkout counts electronic tips once and keeps direct cash tips and Bold fee outside revenue", () => {
  const row = {
    customers: [{ id: 1 }],
    finalTotal: 270000,
    discountTotal: 0,
    payments: [
      { paymentMethod: "BOLD", amount: 270000, processingFee: 13500 },
      { paymentMethod: "TRANSFER", amount: 40000, processingFee: 0 },
    ],
    tips: [
      { paymentMethod: "TRANSFER", amount: 40000 },
      { paymentMethod: "CASH", amount: 10000 },
    ],
  };
  const s = summarize([row]);
  assert.equal(s.difference, 0);
  assert.equal(s.paid + s.fees, 323500);
  assert.equal(s.sales, 270000);
  assert.equal(summarize([row, row]).customers, 1);
});
test("only affected technician checks go stale and notes remain", () => {
  const rows = [1, 2].map((employeeId) => ({
    employeeId,
    fingerprint: "x",
    verified: true,
    note: "revisar",
    weekStart: new Date(),
    reviewerId: 1,
    reviewerName: "Test",
    updatedAt: new Date(),
  }));
  const result = checklist(
    [
      { employeeId: 1, fingerprint: "x" },
      { employeeId: 2, fingerprint: "y" },
    ],
    rows,
  );
  assert.equal(result[0].verified, true);
  assert.equal(result[1].verified, false);
  assert.equal(result[1].note, "revisar");
});
test("shared receipts credit each technician only once, including tips without production", () => {
  const d = {
    checks: [1, 2, 3].map((employeeId) => ({ employeeId })),
    sales: [
      {
        serviceDates: ["2026-12-08"],
        technicians: [
          { name: "Ana", employeeId: 1, production: 70000 },
          { name: "Bea", employeeId: 2, production: 60000 },
        ],
        tips: [
          {
            employeeId: 3,
            employeeName: "Cami",
            amount: 10000,
            paymentMethod: "CASH",
          },
        ],
      },
    ],
  } as WeeklyAuditResponse;
  assert.deepEqual(
    byTechnician(d).map((t) => [t.production, t.tips, t.cash]),
    [
      [70000, 0, 0],
      [60000, 0, 0],
      [0, 10000, 10000],
    ],
  );
});
