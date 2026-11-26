// TEFF Rewards checkout must be explicitly enabled
// through server-side configuration.
//
// Disabled by default in every environment.
//
// This flag controls checkout integration.
// The loyalty program status independently controls
// earning and redeeming rewards.

export function isLoyaltyCheckoutEnabled(): boolean {
  return process.env.TEFF_LOYALTY_CHECKOUT_ENABLED === "true";
}
