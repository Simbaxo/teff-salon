import type { LoyaltyProgramConfig } from "./types";

export type PublicRewardsProgram = Pick<
  LoyaltyProgramConfig,
  | "status"
  | "version"
  | "stampsRequired"
  | "minimumQualifyingPurchase"
  | "welcomeDiscountEnabled"
  | "welcomeDiscountPercent"
  | "welcomeMaximumDiscount"
  | "welcomeMinimumPurchase"
  | "welcomeValidityDays"
  | "rewardDiscountPercent"
  | "rewardMaximumDiscount"
  | "rewardMinimumPurchase"
  | "rewardValidityDays"
>;

export function getPublicRewardsProgram(
  program: LoyaltyProgramConfig,
): PublicRewardsProgram {
  return {
    status: program.status,
    version: program.version,

    stampsRequired: program.stampsRequired,

    minimumQualifyingPurchase: program.minimumQualifyingPurchase,

    welcomeDiscountEnabled: program.welcomeDiscountEnabled,

    welcomeDiscountPercent: program.welcomeDiscountPercent,

    welcomeMaximumDiscount: program.welcomeMaximumDiscount,

    welcomeMinimumPurchase: program.welcomeMinimumPurchase,

    welcomeValidityDays: program.welcomeValidityDays,

    rewardDiscountPercent: program.rewardDiscountPercent,

    rewardMaximumDiscount: program.rewardMaximumDiscount,

    rewardMinimumPurchase: program.rewardMinimumPurchase,

    rewardValidityDays: program.rewardValidityDays,
  };
}
