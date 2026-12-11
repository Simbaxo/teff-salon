import type { LoyaltyRewardType } from "@/generated/prisma/client";

// Welcome discounts follow the normal commission split.
// Milestone, birthday and referral discounts are funded entirely by TEFF.
//
// Manual rewards are not automatically redeemable until
// their administrative commission policy is implemented.
export function isValidLoyaltyCommissionPolicy(
  rewardType: LoyaltyRewardType,
  protectTechnicianCommissions: boolean,
): boolean {
  switch (rewardType) {
    case "WELCOME":
      return protectTechnicianCommissions === false;

    case "VISIT_MILESTONE":
    case "BIRTHDAY":
    case "REFERRAL":
      return protectTechnicianCommissions === true;

    case "MANUAL":
      return false;

    default:
      return false;
  }
}
