import test from "node:test";
import assert from "node:assert/strict";
import { exceedsCashLimit } from "../src/lib/cashbox/threshold";

test("Caja alerts only above 600,000 COP", () => {
  assert.equal(exceedsCashLimit(599_999), false);
  assert.equal(exceedsCashLimit(600_000), false);
  assert.equal(exceedsCashLimit(600_001), true);
});
