import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogMode, planCatalog } from "../scripts/update-catalog-2027.mjs";
import { services, addons, additions } from "../scripts/data/catalog-2027.mjs";

function fixture() {
  const names = [...new Set(additions.flatMap((s) => s.technicians))];
  const employees = names.map((name, i) => ({ id: i + 1, name, active: true, isBookable: true }));
  const assignments = additions.flatMap((s) => s.technicians.map((name) => ({
    serviceId: s.anchor, employeeId: employees.find((e) => e.name === name).id,
  })));
  return {
    serviceRows: services.map((s) => ({ ...s.before })),
    addonRows: addons.map((a) => ({ ...a.before })),
    employees, assignments, links: [],
  };
}

test("prepares 54 active services, 8 new services and 4 retirements at approved prices", () => {
  const p = planCatalog(fixture());
  assert.equal(p.newPlan.length, 8);
  assert.equal(p.servicePlan.filter((s) => s.before.active && !s.after.active).length, 4);
  assert.equal(p.servicePlan.filter((s) => s.after.active).length + p.newPlan.length, 54);
  assert.equal(p.addonPlan.filter((s) => s.after.active).length, 8);
  const prices = new Map(p.servicePlan.map(({ after }) => [after.id, after.price]));
  assert.equal(prices.get(4) + prices.get(5), 100000);
  assert.equal(prices.get(1) + prices.get(2), 120000);
  assert.equal(prices.get(8) + prices.get(9), 100000);
  const spa = p.newPlan.find(({ target }) => target.nameEs === "Manicure Spa");
  assert.equal(spa.target.price + prices.get(18), 220000);
  assert.equal(prices.get(3) + prices.get(18), 220000);
  assert.equal(spa.employeeIds.length, 3);
});

test("accepts an already-applied catalog without creating duplicate services", () => {
  const db = fixture();
  db.serviceRows = services.map((s) => ({ ...s.after }));
  db.addonRows = addons.map((a) => ({ ...a.after }));
  additions.forEach(({ technicians, anchor, addonIds, ...fields }, i) => {
    const id = 100 + i;
    db.serviceRows.push({ id, ...fields });
    db.assignments.push(...technicians.map((name) => ({
      serviceId: id, employeeId: db.employees.find((e) => e.name === name).id,
    })));
    db.links.push(...addonIds.map((addonId) => ({ serviceId: id, addonId })));
  });
  const p = planCatalog(db);
  assert.equal(p.servicePlan.filter((s) => s.changed).length, 0);
  assert.equal(p.addonPlan.filter((s) => s.changed).length, 0);
  assert.ok(p.newPlan.every((s) => s.id !== null));
});

test("fails safely on an unexpected service price, missing qualification or conflicting names", () => {
  let db = fixture();
  db.serviceRows[0].price = 12345;
  assert.throws(() => planCatalog(db), /differs from audited baseline/);
  db = fixture();
  db.assignments = [];
  assert.throws(() => planCatalog(db), /qualification/);
  db = fixture();
  db.serviceRows.push({ id: 99, nameEs: "Manicure Spa", nameEn: "Other" });
  assert.throws(() => planCatalog(db), /conflicting new service/);
});

test("production application is locked until launch and test cannot target production", () => {
  const production = "postgres://example:example@ep-misty-bird-ax2o1u0v-pooler.c-4.us-east-2.aws.neon.tech/neondb";
  const dev = "postgres://example:example@ep-ancient-cherry-ax0y0y4q-pooler.c-4.us-east-2.aws.neon.tech/neondb";
  const env = { DATABASE_URL: production, TEST_DATABASE_URL: dev };
  assert.throws(() => catalogMode(["--apply-production"], env, Date.parse("2027-01-02T04:59:59Z")), /locked/);
  assert.equal(catalogMode(["--apply-production"], env, Date.parse("2027-01-02T05:00:00Z")).apply, true);
  assert.equal(catalogMode(["--preview-production"], env, 0).apply, false);
  assert.throws(() => catalogMode(["--apply-test"], { TEST_DATABASE_URL: production }), /Unexpected database/);
  const localDB = "postgres://example:example@127.0.0.1/teff_catalog_2027_test";
  assert.equal(catalogMode(["--preview-test"], { TEST_DATABASE_URL: localDB }).apply, false);
  assert.equal(catalogMode(["--apply-test"], { TEST_DATABASE_URL: localDB }).production, false);
  assert.throws(() => catalogMode(["--apply-production"], { DATABASE_URL: localDB }, Date.parse("2027-01-02T05:00:00Z")), /Unexpected database/);
  assert.throws(() => catalogMode(["--apply-test"], { TEST_DATABASE_URL: localDB.replace("teff_catalog_2027_test", "teff_rewards_history_test") }), /Unexpected database/);
});
