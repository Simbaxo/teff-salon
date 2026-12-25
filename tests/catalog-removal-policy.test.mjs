import { test } from "node:test";
import assert from "node:assert/strict";
import {
  removalPolicyError, removalEligible, removalPolicyActive, localRemovalPolicyTest,
} from "../src/lib/checkout/removal-policy.ts";
import { calculateCheckoutCommissions } from "../src/lib/checkout/technician-attribution.ts";

const semi = { id: 1, nameEs: "Manicure Semi", price: 60000 };
const extension = { id: 10, nameEs: "Acrílico Esculpido", price: 140000 };
const lashSet = { id: 36, nameEs: "Volumen Híbrido", price: 180000 };
const gel = { key: "addon:gel", id: 10, nameEs: "Retiro Semi", type: "ADDON", price: 0, parentServiceId: 1 };
const ext = { key: "service:16", id: 16, nameEs: "Retiro de Extensiones", type: "SERVICE", price: 0 };
const lash = { key: "service:123", id: 123, nameEs: "Retiro de Pestañas de Otro Salón", type: "SERVICE", price: 0 };
const teffLash = { ...lash, key: "service:124", id: 124, nameEs: "Retiro de Pestañas TEFF" };
const claim = (line, parent, origin) => ({lineKey:line.key,parentServiceId:parent.id,origin});

test("TEFF gel and extension work qualify only with a compatible paid new service", () => {
  assert.equal(removalEligible(gel, semi, "TEFF", false), true);
  assert.equal(removalEligible(ext, extension, "TEFF", false), true);
  assert.equal(removalEligible(ext, extension, "EXTERNAL", true), false);
  assert.equal(removalEligible(ext, { ...extension, price: 0 }, "TEFF", true), false);
  assert.equal(removalPolicyError([gel], [semi], [claim(gel,semi,"TEFF")], false), null);
  assert.ok(removalPolicyError([ext], [], [], false));
});
test("external gel is complimentary only for verified members with paid Semi", () => {
  assert.equal(removalEligible(gel, semi, "EXTERNAL", false), false);
  assert.equal(removalEligible(gel, semi, "EXTERNAL", true), true);
  assert.equal(removalEligible({ ...gel, parentServiceId: 10 }, extension, "EXTERNAL", true), false);
  assert.equal(removalPolicyError([gel], [semi], [claim(gel,semi,"EXTERNAL")], true), null);
  assert.ok(removalPolicyError([gel], [semi], [claim(gel,semi,"EXTERNAL")], false));
});
test("lash removal requires a full set; external removal also requires Rewards", () => {
  assert.equal(removalEligible(lash, lashSet, "EXTERNAL", true), true);
  assert.equal(removalEligible(lash, lashSet, "EXTERNAL", false), false);
  assert.equal(removalEligible(lash, lashSet, "TEFF", true), false);
  assert.equal(removalEligible(teffLash, lashSet, "TEFF", false), true);
  assert.equal(removalEligible(teffLash, { id: 20, nameEs:"Retoque Clásico",price:80000 }, "TEFF", true), false);
});
test("rejects unconfirmed, duplicated or mismatched complimentary lines; permits charged removals", () => {
  assert.ok(removalPolicyError([gel], [semi], undefined, true));
  assert.ok(removalPolicyError([gel], [semi], [claim(gel,semi,"UNKNOWN")], true));
  assert.ok(removalPolicyError([gel,ext], [semi], [claim(gel,semi,"TEFF"),claim(ext,semi,"TEFF")], true));
  assert.equal(removalPolicyError([{...ext,price:20000}], [], [], false), null);
});
test("zero-price removal receives no commission; normal paid removals earn 50 percent", () => {
  const result = calculateCheckoutCommissions([
    { employeeId:1, price:60000 },{ employeeId:2, price:60000 },{ employeeId:3, price:0 },
  ], 1);
  assert.equal(result.find((r)=>r.employeeId===3).commissionAmount,0);
  assert.equal(result.reduce((s,r)=>s+r.commissionBase,0),119999);
  for (const price of [10000,20000,30000]) {
    assert.equal(calculateCheckoutCommissions([{employeeId:1,price}],0)[0].commissionAmount,price/2);
  }
});
test("launch guard permits only the named isolated local test database before January 2", () => {
  assert.equal(removalPolicyActive("2027-01-01"), false);
  assert.equal(removalPolicyActive("2027-01-02"), true);
  const env = {NODE_ENV:"development",TEFF_CATALOG_TEST:"true",DATABASE_URL:"postgres://dummy@127.0.0.1/teff_catalog_2027_test"};
  assert.equal(localRemovalPolicyTest(env),true);
  assert.equal(localRemovalPolicyTest({...env,NODE_ENV:"production"}),false);
  assert.equal(localRemovalPolicyTest({...env,DATABASE_URL:"postgres://dummy@127.0.0.1/teff_rewards_history_test"}),false);
});
