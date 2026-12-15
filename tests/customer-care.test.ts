import test from "node:test";
import assert from "node:assert/strict";
import {
  search,
  permission,
  gap,
  segment,
  metrics,
  similar,
} from "../src/lib/customers/care";
test("search with accents, formatted phones, email and reservation", () => {
  const c = {
    name: "Sofía",
    phone: "+573001234567",
    email: "sofi@example.com",
    bookings: [801],
  };
  for (const q of ["sofia", "300 123", "SOFI@", "#801"])
    assert.ok(search(c, q));
  assert.equal(search(c, "#80"), false);
  assert.ok(similar(c, { ...c, name: "Sofia", email: null, phone: null }));
});
test("follow-up boundaries use calendar days", () => {
  assert.deepEqual([0, 30, 31, 45, 46, 60, 61].map(segment), [
    "active",
    "active",
    "return",
    "return",
    "risk",
    "risk",
    "lost",
  ]);
  assert.equal(gap("2027-01-01", "2026-12-31"), 1);
});
test("verified consent, open bookings, opt-out, cooldown and deferral", () => {
  const m = {
    verifiedPhone: "+573001234567",
    phoneVerifiedAt: new Date(),
    termsVersion: "test",
    privacyPolicyVersion: "test",
    termsAcceptedAt: new Date(),
    privacyPolicyAcceptedAt: new Date(),
    whatsappConsent: true,
    status: "ACTIVE",
  };
  const c = { phone: m.verifiedPhone, noOutreach: false, loyaltyMember: m },
    today = "2026-12-14";
  assert.equal(permission(c, undefined, today, false), "");
  for (const x of [
    { ...c, noOutreach: true },
    { ...c, loyaltyMember: { ...m, termsAcceptedAt: null } },
    { ...c, phone: "+573001234568" },
    { ...c, loyaltyMember: null },
    { ...c, loyaltyMember: { ...m, whatsappConsent: false } },
  ])
    assert.ok(permission(x, undefined, today, false));
  assert.ok(permission(c, undefined, today, true));
  const last = {
    kind: "Inicio",
    createdAt: new Date("2026-12-15T02:00:00Z"),
    due: null,
  };
  assert.ok(permission(c, last, today, false));
  assert.ok(permission(c, { ...last, due: "2026-12-16" }, "2026-12-15", false));
  assert.equal(permission(c, last, "2026-12-15", false), "");
});
test("monthly statistics exclude unverified amounts, count returns and no-shows", () => {
  const v = {
    day: "2026-12-11",
    key: "s1",
    items: [
      { id: 1, name: "Gel", tech: "Rocelys", employeeId: 2, category: "NAILS" },
    ],
    amount: 60000,
  };
  const r = metrics(
    [
      {
        visits: [v, { ...v, key: "s2", day: "2026-11-30" }],
        missed: ["2026-12-10"],
        memberSince: "",
        contacts: ["2026-12-05"],
      },
      {
        visits: [{ ...v, key: "s3", amount: null }],
        missed: [],
        memberSince: "",
        contacts: [],
      },
    ],
    "2026-12",
  );
  assert.equal(r.values["Ticket promedio"], 60000);
  assert.equal(r.values["Inasistencia (%)"], 33);
  assert.equal(r.values["Regresaron tras contacto"], 1);
  assert.equal(r.values.Recurrentes, 1);
  assert.equal(r.values.Nuevos, 1);
  assert.equal(r.techs[0][1], 50);
});
