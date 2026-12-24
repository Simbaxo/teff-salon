import test from "node:test";
import assert from "node:assert/strict";
import {
  encodeLedgerCursor,
  ledgerBoundary,
  ledgerQuery,
  mergeLedgerPage,
  parseLedgerCursor,
} from "../src/lib/cashbox/ledger";

const at = new Date("2026-12-23T19:00:00.000Z");
const old = new Date("2026-12-22T19:00:00.000Z");

test("cash history keeps Bogotá date filters and supports sale number", () => {
  const q = ledgerQuery(new URLSearchParams({
    type: "CASH_SALE", q: "Venta #332", from: "2026-12-22", to: "2026-12-23",
  }));
  assert.equal(q?.cashOnly, true);
  assert.equal(q?.saleId, 332);
  assert.equal(q?.dates.createdAt.gte?.toISOString(), "2026-12-22T05:00:00.000Z");
  assert.equal(q?.dates.createdAt.lt?.toISOString(), "2026-12-24T05:00:00.000Z");
  assert.equal(ledgerQuery(new URLSearchParams("cursor=broken")), null);
  assert.equal(ledgerQuery(new URLSearchParams("type=unknown")), null);
});

test("mixed history orders equal timestamps and overlapping IDs deterministically", () => {
  const rows = [
    { source: "sale" as const, id: 8, createdAt: at },
    { source: "movement" as const, id: 8, createdAt: at },
    { source: "movement" as const, id: 9, createdAt: at },
    { source: "sale" as const, id: 20, createdAt: old },
  ];
  const page = mergeLedgerPage(rows, 2);
  assert.deepEqual(page.movements.map(r => [r.source, r.id]), [
    ["movement", 9], ["movement", 8],
  ]);
  assert.deepEqual(parseLedgerCursor(page.nextCursor!), rows[1]);
  assert.equal(mergeLedgerPage(rows.slice(0, 1), 2).nextCursor, null);
});

test("mixed keyset boundaries include older rows and all eligible ties", () => {
  const movement = { source: "movement" as const, id: 8, createdAt: at };
  const sale = { source: "sale" as const, id: 8, createdAt: at };
  assert.deepEqual(ledgerBoundary(movement, "sale"), {
    OR: [{ createdAt: { lt: at } }, { createdAt: at }],
  });
  assert.deepEqual(ledgerBoundary(sale, "movement"), { createdAt: { lt: at } });
  assert.deepEqual(ledgerBoundary(sale, "sale"), {
    OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: 8 } }],
  });
  assert.deepEqual(parseLedgerCursor(encodeLedgerCursor(sale)), sale);
  assert.equal(parseLedgerCursor("2026-12-23T19:00:00.000Z|sale|0"), null);
  assert.equal(parseLedgerCursor("2026-12-23T19:00:00.000Z|other|8"), null);
});
