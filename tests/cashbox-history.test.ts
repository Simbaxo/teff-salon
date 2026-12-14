import test from "node:test";
import assert from "node:assert/strict";
import { historyQuery } from "../src/lib/cashbox/history";

const query = (s: string) => historyQuery(new URLSearchParams(s));

test("Caja applies both inclusive calendar dates in Bogotá", () => {
  const filters = query(
    "from=2026-12-14&to=2026-12-14&type=CASH_EXPENSE&q=insumos",
  );
  assert.equal(
    filters?.dates.createdAt.gte?.toISOString(),
    "2026-12-14T05:00:00.000Z",
  );
  assert.equal(
    filters?.dates.createdAt.lt?.toISOString(),
    "2026-12-15T05:00:00.000Z",
  );
  assert.equal(filters?.type, "CASH_EXPENSE");
  assert.deepEqual(filters?.search, {
    contains: "insumos",
    mode: "insensitive",
  });
});
test("Caja pages skip the previous cursor and request one extra record", () => {
  assert.deepEqual(query("cursor=67&limit=10")?.paging, {
    cursor: { id: 67 },
    skip: 1,
    take: 11,
  });
  assert.equal(query("")?.limit, 50);
});
test("Caja rejects invalid history filters", () => {
  for (const raw of [
    "cursor=-1",
    "limit=51",
    "type=toString",
    "from=2026-02-30",
    "from=2026-12-15&to=2026-12-14",
    "limit=0",
    "cursor=1.5",
  ])
    assert.equal(query(raw), null);
});
