// Enable attributed checkout only against the approved local test database.
// Production authorization is handled separately.
export function isAttributedCheckoutTestEnabled(): boolean {
  if (
    process.env.TEFF_ATTRIBUTED_CHECKOUT_TEST !== "true" ||
    process.env.NODE_ENV !== "development" ||
    process.env.TEFF_PAYROLL_TEST !== "true"
  ) {
    return false;
  }

  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    return false;
  }

  try {
    const url = new URL(databaseUrl);

    // Never authorize attributed checkout tests against Neon.
    return (
      url.hostname === "127.0.0.1" &&
      url.port === "5433" &&
      url.pathname === "/teff_rewards_history_test" &&
      url.username === "teff_local"
    );
  } catch {
    return false;
  }
}
