import { addTeffDays, getTeffDayStart } from "@/lib/datetime";

import { LOYALTY_TIME_ZONE } from "./constants";

const MILLISECONDS_PER_DAY = 86_400_000;

const localDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: LOYALTY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function assertValidDate(value: Date): void {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error("LOYALTY_INVALID_DATE");
  }
}

function assertValidDays(days: number): void {
  if (!Number.isSafeInteger(days) || days < 0) {
    throw new Error("LOYALTY_INVALID_DAY_COUNT");
  }
}

// Convert an absolute timestamp into a Colombia-local
// calendar date without depending on the server timezone.
export function getLoyaltyLocalDate(value: Date = new Date()): string {
  assertValidDate(value);

  const parts = localDateFormatter.formatToParts(value);

  const year = parts.find((part) => part.type === "year")?.value;

  const month = parts.find((part) => part.type === "month")?.value;

  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error("LOYALTY_INVALID_DATE");
  }

  const result = `${year.padStart(4, "0")}-${month}-${day}`;

  if (!isValidLoyaltyCalendarDate(result)) {
    throw new Error("LOYALTY_INVALID_DATE");
  }

  return result;
}

// Validate YYYY-MM-DD and reject impossible dates.
export function isValidLoyaltyCalendarDate(value: string): boolean {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000-")
  ) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

// Determine whether two timestamps belong to the
// same Colombia-local calendar day.
export function isSameLoyaltyDay(first: Date, second: Date): boolean {
  return getLoyaltyLocalDate(first) === getLoyaltyLocalDate(second);
}

// Add an exact number of days to a timestamp.
// Colombia does not observe daylight saving time.
export function addLoyaltyValidityDays(value: Date, days: number): Date {
  assertValidDate(value);
  assertValidDays(days);

  const result = new Date(value.getTime() + days * MILLISECONDS_PER_DAY);

  assertValidDate(result);

  return result;
}

// Calculate the expiration of an issued reward.
export function calculateRewardExpiration(
  earnedAt: Date,
  validityDays: number,
): Date {
  if (validityDays <= 0) {
    throw new Error("LOYALTY_INVALID_DAY_COUNT");
  }

  return addLoyaltyValidityDays(earnedAt, validityDays);
}

// A reward expires at the exact expiration timestamp.
export function isLoyaltyExpired(
  expiresAt: Date,
  now: Date = new Date(),
): boolean {
  assertValidDate(expiresAt);
  assertValidDate(now);

  return now.getTime() >= expiresAt.getTime();
}

// Stamp expiration depends on the last qualifying visit,
// not the date each individual stamp was awarded.
export function calculateStampExpiration(
  lastQualifyingVisitAt: Date | null,
  inactivityDays: number,
): Date | null {
  assertValidDays(inactivityDays);

  if (inactivityDays === 0) {
    throw new Error("LOYALTY_INVALID_DAY_COUNT");
  }

  if (lastQualifyingVisitAt === null) {
    return null;
  }

  return addLoyaltyValidityDays(lastQualifyingVisitAt, inactivityDays);
}

export function areLoyaltyStampsExpired(
  lastQualifyingVisitAt: Date | null,
  inactivityDays: number,
  now: Date = new Date(),
): boolean {
  assertValidDate(now);

  const expiresAt = calculateStampExpiration(
    lastQualifyingVisitAt,
    inactivityDays,
  );

  return expiresAt !== null && isLoyaltyExpired(expiresAt, now);
}

// Calculate when an expiration reminder becomes due.
export function calculateLoyaltyReminderTime(
  expiresAt: Date,
  daysBeforeExpiration: number,
): Date {
  assertValidDate(expiresAt);
  assertValidDays(daysBeforeExpiration);

  const result = new Date(
    expiresAt.getTime() - daysBeforeExpiration * MILLISECONDS_PER_DAY,
  );

  assertValidDate(result);

  return result;
}

// Historical import includes the preceding calendar days,
// excluding the launch date itself.
//
// Start is inclusive; end is exclusive.
export function getLoyaltyHistoricalWindow(
  launchedAt: Date,
  lookbackDays: number,
): {
  windowStart: string;
  windowEnd: string;
  startInclusive: Date;
  endExclusive: Date;
} {
  assertValidDate(launchedAt);
  assertValidDays(lookbackDays);

  const windowEnd = getLoyaltyLocalDate(launchedAt);

  const windowStart = addTeffDays(windowEnd, -lookbackDays);

  if (!isValidLoyaltyCalendarDate(windowStart)) {
    throw new Error("LOYALTY_INVALID_DATE");
  }

  return {
    windowStart,
    windowEnd,
    startInclusive: getTeffDayStart(windowStart),
    endExclusive: getTeffDayStart(windowEnd),
  };
}

// Evaluate an existing service calendar date against
// the approved historical import window.
export function isWithinLoyaltyHistoricalWindow(
  visitDate: string,
  launchedAt: Date,
  lookbackDays: number,
): boolean {
  if (!isValidLoyaltyCalendarDate(visitDate)) {
    return false;
  }

  const window = getLoyaltyHistoricalWindow(launchedAt, lookbackDays);

  return visitDate >= window.windowStart && visitDate < window.windowEnd;
}
