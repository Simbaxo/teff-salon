import test from "node:test";
import assert from "node:assert/strict";
import { technicians, technicianPeriod } from "../src/lib/admin/technicians";
const staff = [1, 2, 3].map((id) => ({
  id,
  name: "Prueba " + id,
  active: true,
  isBookable: true,
}));
const monday = "2026-12-14",
  range = { from: monday, to: monday };
const appointment = (employeeId: number, date = monday) => ({
  appointment: {
    employeeId,
    date: new Date(date),
    startTime: "10:00",
    customer: { id: 7, name: "Prueba" },
  },
});
const sale = {
  id: 42,
  saleAppointments: [appointment(1), appointment(2)],
  commissions: [
    {
      employeeId: 1,
      commissionBase: 60000,
      commissionAmount: 30000,
      status: "PAID",
    },
    {
      employeeId: 2,
      commissionBase: 80000,
      commissionAmount: 40000,
      status: "PENDING",
    },
  ],
  tips: [{ employeeId: 2, amount: 10000 }],
  lineItems: [
    { employeeId: 1, itemType: "SERVICE", itemName: "Gel" },
    { employeeId: 1, itemType: "ADDON", itemName: "Diseño" },
  ],
};
test("shared checkout counts once, commissions and tips stay with their recipients", () => {
  const { team, rows } = technicians(staff, [sale], range);
  assert.deepEqual(team, {
    customers: 1,
    sales: 1,
    production: 140000,
    commission: 70000,
    pending: 40000,
    tips: 10000,
  });
  assert.equal(rows[0].tips, 0);
  assert.equal(rows[1].tips, 10000);
  assert.equal(rows[2].sales, 0);
  assert.deepEqual(rows[0].services, [["Gel", 1]]);
});
test("service calendar dates include Monday and exclude Sunday and Tuesday", () => {
  const list = ["2026-12-13", monday, "2026-12-15"].map((date, id) => ({
    ...sale,
    id,
    saleAppointments: [appointment(1, date)],
  }));
  const report = technicians(staff, list, range);
  assert.deepEqual(
    report.rows[0].activity.map((a) => a.id),
    [1],
  );
  assert.equal(report.rows[1].production, 80000);
});
test("multiple dates flagged without duplicating production", () => {
  const report = technicians(
    staff,
    [
      {
        ...sale,
        saleAppointments: [appointment(1), appointment(2, "2026-12-15")],
      },
    ],
    range,
  );
  assert.deepEqual(report.issues, [42]);
  assert.equal(report.team.production, 0);
});
test("tips alone do not add a transaction, repeated commissions do not duplicate visits", () => {
  const r = technicians(
    staff,
    [{ ...sale, commissions: [sale.commissions[0], sale.commissions[0]] }],
    range,
  );
  assert.equal(r.rows[0].sales, 1);
  assert.equal(r.rows[0].average, 120000);
  assert.equal(r.rows[1].tips, 10000);
  assert.equal(r.rows[1].sales, 0);
});
test("week uses prior weekdays, existing links retain custom dates", () => {
  assert.deepEqual(technicianPeriod(monday, {}).previous, {
    from: "2026-12-07",
    to: "2026-12-07",
  });
  assert.deepEqual(
    technicianPeriod(monday, { range: "CUSTOM", ...range }).current,
    range,
  );
});
