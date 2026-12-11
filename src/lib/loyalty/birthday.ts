import { isRewardsCampaignLegalCopyEffective } from "./legal-documents";

const daysPerMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isLoyaltyBirthdayCampaignEnabled(): boolean {
  return process.env.TEFF_LOYALTY_BIRTHDAY_CAMPAIGN_ENABLED === "true" &&
    (process.env.NODE_ENV !== "production" || isRewardsCampaignLegalCopyEffective());
}

export function isLoyaltyBirthdayWhatsAppEnabled(): boolean {
  return process.env.TEFF_LOYALTY_BIRTHDAY_WHATSAPP_ENABLED === "true" &&
    isLoyaltyBirthdayCampaignEnabled();
}

export function getBirthdayMonthLength(month: number): number {
  return daysPerMonth[month - 1] ?? 0;
}

export function isValidBirthdayMonthDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{2}-\d{2}$/.test(value) || value.length !== 5) {
    return false;
  }

  const [month, day] = value.split("-").map(Number);
  return day > 0 && day <= getBirthdayMonthLength(month);
}
