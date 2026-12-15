import test from "node:test";
import assert from "node:assert/strict";
import {
  monthWindows,
  scenario,
  normalize,
  segment,
} from "../src/lib/loyalty/owner-insights";
const welcome = {
  minimumPurchase: 60000,
  maximumDiscount: 20000,
  discountPercent: 10,
  protectTechnicianCommissions: false,
};
test("Bogota reporting month starts at 05 UTC, with January rollover", () => {
  const [current, prior] = monthWindows(new Date("2027-01-01T05:32:00Z"));
  assert.equal(current.gte.toISOString(), "2027-01-01T05:00:00.000Z");
  assert.equal(prior.lte.toISOString(), "2026-12-01T05:32:00.000Z");
  assert.equal(
    monthWindows(new Date("2027-01-01T04:59:00Z"))[0].gte.getUTCMonth(),
    11,
  );
});
test("previous period clamps at February end", () => {
  assert.equal(
    monthWindows(new Date("2027-03-31T15:00:00Z"))[1].lte.toISOString(),
    "2027-03-01T04:59:59.999Z",
  );
});
test("welcome cap and commission split per sale", () => {
  assert.deepEqual(scenario(300000, 2, 50, welcome), {
    discount: 40000,
    commission: 20000,
    cost: 20000,
  });
  assert.equal(scenario(100000, 1, 25, welcome)?.cost, 7500);
});
test("milestone preserves commissions", () => {
  assert.deepEqual(
    scenario(130000, 10, 50, {
      ...welcome,
      discountPercent: 20,
      maximumDiscount: 40000,
      protectTechnicianCommissions: true,
    }),
    { discount: 260000, commission: 0, cost: 260000 },
  );
});
test("reject invalid scenario and under minimum ticket", () => {
  for (const price of [0, 59999, NaN])
    assert.equal(scenario(price, 1, 50, welcome), null);
  assert.equal(scenario(60000, 1.5, 50, welcome), null);
  assert.equal(scenario(60000, 1, 101, welcome), null);
});
test("accent independent search and allowlisted member filters", () => {
  assert.equal(normalize(" SofÍA "), "sofia");
  assert.equal(segment("__proto__"), "all");
  assert.equal(segment("near"), "near");
});
