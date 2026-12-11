import { isRewardsCampaignLegalCopyEffective } from "./legal-documents";

export function isLoyaltyReferralCampaignEnabled(): boolean {
  return process.env.TEFF_LOYALTY_REFERRAL_CAMPAIGN_ENABLED === "true" &&
    (process.env.NODE_ENV !== "production" || isRewardsCampaignLegalCopyEffective());
}

export function isValidLoyaltyReferralCode(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 22 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

export const REFERRAL_QUALIFYING_PURCHASE = 60_000;

export const REFERRAL_REWARD_TERMS = {
  discountPercent: 10,
  maximumDiscount: 20_000,
  minimumPurchase: 60_000,
  protectTechnicianCommissions: true,
  validityDays: 30,
} as const;
