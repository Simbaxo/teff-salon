import { test } from "node:test";
import assert from "node:assert/strict";
import {
  december,
  progress,
  validPlan,
  copyPlan,
  rule,
} from "../src/lib/receptionist/goals";
const base = { sales: 0, count: 0, stars: 0, reviews: 0, five: 0, members: 0 };
const total = (facts: Partial<typeof base>) =>
  progress(december(), { ...base, ...facts }, "2026-12-14").earned;
test("December milestones stack and stop at 300000 COP", () => {
  assert.equal(total({}), 0);
  assert.equal(total({ sales: 17999999, count: 200 }), 0);
  assert.equal(total({ sales: 18000000, count: 200 }), 100000);
  assert.equal(total({ sales: 20000000, count: 200 }), 150000);
  assert.equal(
    total({ sales: 20000000, count: 150, reviews: 30, five: 30, stars: 150 }),
    300000,
  );
});
test("ticket uses unrounded per-sale average", () => {
  assert.equal(total({ sales: 389999, count: 3 }), 0);
  assert.equal(total({ sales: 390000, count: 3 }), 50000);
});
test("Google requires both five-star count and exact monthly average", () => {
  assert.equal(total({ reviews: 29, five: 29, stars: 145 }), 0);
  assert.equal(total({ reviews: 35, five: 30, stars: 168 }), 100000);
  assert.equal(total({ reviews: 35, five: 30, stars: 167 }), 0);
});
test("open days and final day include today", () => {
  const p = december();
  p.closed = ["2026-12-25"];
  const s = progress(p, base, "2026-12-14");
  assert.equal(s.remaining, 17);
  assert.equal(s.rows[0].daily, 1058824);
  assert.equal(progress(p, base, p.end).remaining, 1);
  assert.equal(progress(p, base, "2027-01-01").remaining, 0);
});
test("copy resets custom progress, closed dates and month boundaries", () => {
  const p = december();
  p.rules.push({ ...rule("manual", 3, 10000), value: 3 });
  p.closed = [p.start];
  assert.equal(progress(p, base, p.start).earned, 10000);
  const copy = copyPlan(p, "2027-02");
  assert.equal(copy.end, "2027-02-28");
  assert.equal(copy.closed.length, 0);
  assert.equal(progress(copy, base, copy.start).earned, 0);
  assert.ok(validPlan("2027-02", copy));
  assert.ok(!validPlan("2027-02", { ...copy, end: "2027-02-29" }));
});
test("reject invalid bonuses, duplicate fixed rules and invalid thresholds", () => {
  const p = december();
  assert.ok(validPlan("2026-12", p));
  assert.ok(!validPlan("2026-12", { ...p, rating: 5.1 }));
  assert.ok(!validPlan("2026-12", { ...p, rules: [...p.rules, p.rules[0]] }));
  p.rules[0].bonus = -1;
  assert.ok(!validPlan("2026-12", p));
});
test("disabled targets do not contribute to the maximum or payout", () => {
  const p = december();
  p.rules[0].enabled = false;
  const s = progress(p, { ...base, sales: 18000000, count: 200 }, p.end);
  assert.equal(s.maximum, 200000);
  assert.equal(s.earned, 0);
});
test("pace matches the projected total for each sales milestone", () => {
  const s = progress(
    december(),
    { ...base, sales: 8450000, count: 65 },
    "2026-12-14",
  );
  assert.equal(s.projected, 18710714);
  assert.equal(s.rows[0].behind, false);
  assert.equal(s.rows[1].behind, true);
});
