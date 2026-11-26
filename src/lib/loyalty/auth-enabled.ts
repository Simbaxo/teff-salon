// Public Rewards authentication is disabled
// until enrollment and verification are ready.
//
// Independent of checkout integration and
// the loyalty program's activation status.

export function isLoyaltyAuthEnabled(): boolean {
  return process.env.TEFF_LOYALTY_AUTH_ENABLED === "true";
}
