import assert from "node:assert/strict";
import { test } from "node:test";
import { getHolidayHours, isOutsideHolidayHours } from "../src/lib/appointments/holiday-hours";

for (const date of ["2026-12-24", "2026-12-31"]) {
  test(`${date}: appointments must fit within 09:00–16:00`, () => {
    assert.equal(isOutsideHolidayHours(date, 540, 60), false);
    assert.equal(isOutsideHolidayHours(date, 539, 30), true);
    assert.equal(isOutsideHolidayHours(date, 930, 30), false);
    assert.equal(isOutsideHolidayHours(date, 931, 30), true);
    assert.equal(isOutsideHolidayHours(date, 900, 60), false);
    assert.equal(isOutsideHolidayHours(date, 900, 61), true);
    assert.equal(isOutsideHolidayHours(date, 780, 180), false);
    assert.equal(isOutsideHolidayHours(date, 780, 181), true);
    assert.equal(isOutsideHolidayHours(date, 960, 0), true);
  });
}

for (const date of ["2026-12-25", "2027-01-01"]) {
  test(`${date}: closed all day`, () => {
    assert.equal(getHolidayHours(date)?.closed, true);
    assert.equal(isOutsideHolidayHours(date, 600, 30), true);
  });
}

test("Normal hours resume January 2 and the override does not recur", () => {
  for (const date of ["2026-12-23", "2026-12-26", "2027-01-02", "2027-12-24"]) {
    assert.equal(getHolidayHours(date), undefined);
    assert.equal(isOutsideHolidayHours(date, 1110, 90), false);
  }
});
