import { isValidBirthdayMonthDay } from "./birthday";
import { addLoyaltyValidityDays, getLoyaltyLocalDate, isValidLoyaltyCalendarDate } from "./dates";

export const BIRTHDAY_REWARD_TERMS = {
  discountPercent: 15,
  maximumDiscount: 25_000,
  minimumPurchase: 60_000,
  protectTechnicianCommissions: true,
  validityDays: 14,
} as const;

function birthdayDate(year: number, monthDay: string): string {
  const date = `${year}-${monthDay}`;
  return monthDay === "02-29" && !isValidLoyaltyCalendarDate(date)
    ? `${year}-02-28`
    : date;
}

export function getBirthdayRewardWindow(monthDay: string, now: Date) {
  if (!isValidBirthdayMonthDay(monthDay)) return null;

  const today = getLoyaltyLocalDate(now);
  let year = Number(today.slice(0, 4));
  if (birthdayDate(year, monthDay) > today) year--;

  const startsAt = new Date(`${birthdayDate(year, monthDay)}T00:00:00-05:00`);
  const expiresAt = addLoyaltyValidityDays(startsAt, BIRTHDAY_REWARD_TERMS.validityDays);
  if (now >= expiresAt) return null;

  return { year, startsAt, nextDay: addLoyaltyValidityDays(startsAt, 1), expiresAt };
}

// Include missed runs only while their original 14-day reward window is open.
export function getBirthdayRewardCandidateDates(now: Date): string[] {
  const monthDays = new Set<string>();
  for (let offset = 0; offset < BIRTHDAY_REWARD_TERMS.validityDays; offset++) {
    const date = getLoyaltyLocalDate(new Date(now.getTime() - offset * 86_400_000));
    monthDays.add(date.slice(5));
    if (date.endsWith("-02-28") && !isValidLoyaltyCalendarDate(`${date.slice(0, 4)}-02-29`)) {
      monthDays.add("02-29");
    }
  }
  return [...monthDays];
}
