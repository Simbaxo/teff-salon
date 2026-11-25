import assert from "node:assert/strict";
import { test } from "node:test";

import {
  getLoyaltyLocalDate,
  isValidLoyaltyCalendarDate,
  isSameLoyaltyDay,
  addLoyaltyValidityDays,
  calculateRewardExpiration,
  isLoyaltyExpired,
  calculateStampExpiration,
  areLoyaltyStampsExpired,
  calculateLoyaltyReminderTime,
  getLoyaltyHistoricalWindow,
  isWithinLoyaltyHistoricalWindow,
} from "../src/lib/loyalty/dates";

const earnedAt = new Date("2026-11-25T15:00:00.000Z");

test("uses Colombia-local dates before UTC midnight boundary", () => {
  assert.equal(
    getLoyaltyLocalDate(new Date("2026-11-25T04:59:59.999Z")),
    "2026-11-24",
  );
});

test("recognizes midnight in Colombia", () => {
  assert.equal(
    getLoyaltyLocalDate(new Date("2026-11-25T05:00:00.000Z")),
    "2026-11-25",
  );
});

test("validates real calendar dates", () => {
  assert.equal(isValidLoyaltyCalendarDate("2026-11-25"), true);

  assert.equal(isValidLoyaltyCalendarDate("2028-02-29"), true);
});

test("rejects impossible calendar dates", () => {
  for (const value of [
    "2026-02-29",
    "2026-02-30",
    "2026-13-01",
    "2026-00-01",
    "2026-04-31",
    "0000-01-01",
  ]) {
    assert.equal(isValidLoyaltyCalendarDate(value), false);
  }
});

test("rejects invalid calendar date formats", () => {
  for (const value of ["2026-1-01", "25/11/2026", "2026-11-25T00:00:00Z", ""]) {
    assert.equal(isValidLoyaltyCalendarDate(value), false);
  }
});

test("recognizes the same Colombia-local day", () => {
  assert.equal(
    isSameLoyaltyDay(
      new Date("2026-11-25T05:00:00.000Z"),
      new Date("2026-11-26T04:59:59.999Z"),
    ),
    true,
  );
});

test("distinguishes consecutive Colombia-local days", () => {
  assert.equal(
    isSameLoyaltyDay(
      new Date("2026-11-25T04:59:59.999Z"),
      new Date("2026-11-25T05:00:00.000Z"),
    ),
    false,
  );
});

test("calculates the 60-day earned reward expiration", () => {
  assert.equal(
    calculateRewardExpiration(earnedAt, 60).toISOString(),
    "2027-01-24T15:00:00.000Z",
  );
});

test("calculates the 30-day welcome reward expiration", () => {
  assert.equal(
    calculateRewardExpiration(earnedAt, 30).toISOString(),
    "2026-12-25T15:00:00.000Z",
  );
});

test("supports adding zero days", () => {
  assert.equal(
    addLoyaltyValidityDays(earnedAt, 0).getTime(),
    earnedAt.getTime(),
  );
});

test("reward remains valid immediately before expiration", () => {
  const expiresAt = calculateRewardExpiration(earnedAt, 60);

  assert.equal(
    isLoyaltyExpired(expiresAt, new Date(expiresAt.getTime() - 1)),
    false,
  );
});

test("reward expires at the exact expiration timestamp", () => {
  const expiresAt = calculateRewardExpiration(earnedAt, 60);

  assert.equal(isLoyaltyExpired(expiresAt, expiresAt), true);
});

test("reward remains expired after expiration", () => {
  const expiresAt = calculateRewardExpiration(earnedAt, 60);

  assert.equal(
    isLoyaltyExpired(expiresAt, new Date(expiresAt.getTime() + 1)),
    true,
  );
});

test("calculates 365-day stamp inactivity expiration", () => {
  assert.equal(
    calculateStampExpiration(earnedAt, 365)?.toISOString(),
    "2027-11-25T15:00:00.000Z",
  );
});

test("returns no stamp expiration without a qualifying visit", () => {
  assert.equal(calculateStampExpiration(null, 365), null);
});

test("new qualifying visits reset stamp inactivity expiration", () => {
  const latestVisit = new Date("2026-12-25T15:00:00.000Z");

  assert.equal(
    calculateStampExpiration(latestVisit, 365)?.toISOString(),
    "2027-12-25T15:00:00.000Z",
  );
});

test("stamps remain valid before inactivity expiration", () => {
  const expiresAt = calculateStampExpiration(earnedAt, 365)!;

  assert.equal(
    areLoyaltyStampsExpired(earnedAt, 365, new Date(expiresAt.getTime() - 1)),
    false,
  );
});

test("stamps expire at the inactivity deadline", () => {
  const expiresAt = calculateStampExpiration(earnedAt, 365)!;

  assert.equal(areLoyaltyStampsExpired(earnedAt, 365, expiresAt), true);
});

test("does not expire stamps without qualifying activity", () => {
  assert.equal(areLoyaltyStampsExpired(null, 365, earnedAt), false);
});

test("calculates seven-day reward reminders", () => {
  const expiresAt = calculateRewardExpiration(earnedAt, 60);

  assert.equal(
    calculateLoyaltyReminderTime(expiresAt, 7).toISOString(),
    "2027-01-17T15:00:00.000Z",
  );
});

test("calculates one-day reward reminders", () => {
  const expiresAt = calculateRewardExpiration(earnedAt, 60);

  assert.equal(
    calculateLoyaltyReminderTime(expiresAt, 1).toISOString(),
    "2027-01-23T15:00:00.000Z",
  );
});

test("calculates stamp inactivity reminders", () => {
  const expiresAt = calculateStampExpiration(earnedAt, 365)!;

  assert.equal(
    calculateLoyaltyReminderTime(expiresAt, 30).toISOString(),
    "2027-10-26T15:00:00.000Z",
  );
});

test("calculates the 30-day historical import window", () => {
  const result = getLoyaltyHistoricalWindow(earnedAt, 30);

  assert.equal(result.windowStart, "2026-10-26");

  assert.equal(result.windowEnd, "2026-11-25");

  assert.equal(result.startInclusive.toISOString(), "2026-10-26T05:00:00.000Z");

  assert.equal(result.endExclusive.toISOString(), "2026-11-25T05:00:00.000Z");
});

test("includes the first historical calendar day", () => {
  assert.equal(
    isWithinLoyaltyHistoricalWindow("2026-10-26", earnedAt, 30),
    true,
  );
});

test("includes the day before launch", () => {
  assert.equal(
    isWithinLoyaltyHistoricalWindow("2026-11-24", earnedAt, 30),
    true,
  );
});

test("excludes the launch date from historical import", () => {
  assert.equal(
    isWithinLoyaltyHistoricalWindow("2026-11-25", earnedAt, 30),
    false,
  );
});

test("excludes visits before the historical window", () => {
  assert.equal(
    isWithinLoyaltyHistoricalWindow("2026-10-25", earnedAt, 30),
    false,
  );
});

test("zero-day historical lookback excludes every visit", () => {
  assert.equal(
    isWithinLoyaltyHistoricalWindow("2026-11-24", earnedAt, 0),
    false,
  );

  assert.equal(
    isWithinLoyaltyHistoricalWindow("2026-11-25", earnedAt, 0),
    false,
  );
});

test("rejects invalid historical visit dates", () => {
  assert.equal(
    isWithinLoyaltyHistoricalWindow("2026-11-31", earnedAt, 30),
    false,
  );
});

test("rejects invalid timestamps", () => {
  assert.throws(
    () => getLoyaltyLocalDate(new Date("invalid")),
    /LOYALTY_INVALID_DATE/,
  );
});

test("rejects invalid day counts", () => {
  for (const days of [-1, 1.5, NaN, Infinity]) {
    assert.throws(
      () => addLoyaltyValidityDays(earnedAt, days),
      /LOYALTY_INVALID_DAY_COUNT/,
    );
  }
});

test("rejects zero-day reward validity", () => {
  assert.throws(
    () => calculateRewardExpiration(earnedAt, 0),
    /LOYALTY_INVALID_DAY_COUNT/,
  );
});

test("rejects zero-day stamp inactivity validity", () => {
  assert.throws(
    () => calculateStampExpiration(earnedAt, 0),
    /LOYALTY_INVALID_DAY_COUNT/,
  );
});

test("rejects expiration dates outside the supported range", () => {
  assert.throws(
    () => addLoyaltyValidityDays(earnedAt, Number.MAX_SAFE_INTEGER),
    /LOYALTY_INVALID_DATE/,
  );
});

test("rejects negative reminder intervals", () => {
  assert.throws(
    () => calculateLoyaltyReminderTime(earnedAt, -1),
    /LOYALTY_INVALID_DAY_COUNT/,
  );
});
