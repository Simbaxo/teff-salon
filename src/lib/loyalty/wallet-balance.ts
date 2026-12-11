import type { LoyaltyMemberBalance } from "./member-balance";

export function toLoyaltyWalletBalance(balance: LoyaltyMemberBalance) {
  if (!balance.canViewCard) {
    return null;
  }

  const { progress } = balance;

  // Use the same eligible counts shown on the Rewards web card.
  return {
    availableStamps: progress.availableStamps,
    requiredStamps: progress.requiredStamps,
    availableRewards: progress.availableRewards,
  };
}
