// Public Rewards authentication is independently
// controlled and disabled by default.

export function isLoyaltyAuthEnabled(): boolean {
  if (process.env.TEFF_LOYALTY_AUTH_ENABLED !== "true") {
    return false;
  }

  const isProduction =
    process.env.NODE_ENV === "production" &&
    process.env.VERCEL === "1" &&
    process.env.VERCEL_ENV === "production" &&
    process.env.VERCEL_TARGET_ENV === "production";

  if (isProduction) {
    return true;
  }

  const isLocal =
    process.env.VERCEL !== "1" &&
    !process.env.VERCEL_ENV &&
    !process.env.VERCEL_TARGET_ENV &&
    (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test");

  if (!isLocal) {
    return false;
  }

  // Local authentication must use an isolated
  // PostgreSQL development database.
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");

    return (
      url.protocol === "postgresql:" &&
      url.hostname === "127.0.0.1" &&
      url.port === "5433" &&
      url.username === "teff_local" &&
      ["/teff_rewards_test", "/teff_rewards_history_test"].includes(
        url.pathname,
      ) &&
      url.search === "?sslmode=disable"
    );
  } catch {
    return false;
  }
}
