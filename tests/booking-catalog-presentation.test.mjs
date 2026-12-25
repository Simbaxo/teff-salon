import { test } from "node:test";
import assert from "node:assert/strict";
import { services, additions } from "../scripts/data/catalog-2027.mjs";
import {
  compareBookingServiceOrder,
  getBookingServiceDescription,
  isNailRepairAddon,
} from "../src/lib/booking/catalog-presentation.ts";

const approved = [
  ...services.map((s) => s.after).filter((s) => s.active),
  ...additions,
];

test("all 54 active services have concise descriptions in both languages", () => {
  assert.equal(approved.length, 54);
  for (const service of approved) {
    for (const language of ["es", "en"]) {
      const description = getBookingServiceDescription(service, language);
      assert.ok(description, service.nameEs + " missing " + language);
      assert.ok(description.length <= 115, service.nameEs + " description too long");
    }
  }
  assert.equal(getBookingServiceDescription({ nameEs: "Unknown", nameEn: "Unknown", category: "NAILS" }, "es"), undefined);
});

test("spa and new lash fills appear in the relevant menu order regardless of generated IDs", () => {
  const names = [...approved].sort(compareBookingServiceOrder).map((s) => s.nameEs);
  assert.ok(names.indexOf("Manicure Semi") < names.indexOf("Manicure Spa"));
  assert.ok(names.indexOf("Manicure Spa") < names.indexOf("Manicure Rubber Base"));
  assert.ok(names.indexOf("Retoque Volumen Híbrido") < names.indexOf("Retiro de Pestañas TEFF"));
});

test("nail repair remains first for both current and renamed catalogs", () => {
  assert.ok(isNailRepairAddon({ id: 7, nameEs: "Reparación / Alargamiento de Uña", nameEn: "Nail Repair / Extension" }));
  assert.ok(isNailRepairAddon({ id: 7, nameEs: "Reparación de Uña", nameEn: "Nail Repair" }));
  assert.equal(isNailRepairAddon({ id: 5, nameEs: "Diseño Sencillo", nameEn: "Simple Nail Art" }), false);
});
