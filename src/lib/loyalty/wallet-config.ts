import type { LoyaltyWalletProvider } from "@/generated/prisma/client";

export const LOYALTY_WALLET_LIMITS = {
  batchSize: 5,

  maxAttempts: 3,

  executionBudgetMs: 30_000,

  lockTimeoutMinutes: 15,

  retryDelayMinutes: [1, 5],

  // Periodic reconciliation limits.
  reconciliationBatchSize: 20,
  reconciliationIntervalMinutes: 60,
  reconciliationErrorDelayMinutes: 15,
  reconciliationExecutionBudgetMs: 30_000,
} as const;

// Restrict Wallet operations to Vercel production
// or an explicitly isolated local database.
export function isLoyaltyWalletEnvironmentAllowed(): boolean {
  const isProduction =
    process.env.NODE_ENV === "production" &&
    process.env.VERCEL === "1" &&
    process.env.VERCEL_ENV === "production" &&
    process.env.VERCEL_TARGET_ENV === "production";

  const isLocal =
    process.env.VERCEL !== "1" &&
    !process.env.VERCEL_ENV &&
    !process.env.VERCEL_TARGET_ENV &&
    (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test");

  try {
    const url = new URL(process.env.DATABASE_URL ?? "");

    if (isProduction) {
      return (
        url.protocol === "postgresql:" &&
        url.hostname ===
          "ep-misty-bird-ax2o1u0v-pooler.c-4.us-east-2.aws.neon.tech" &&
        (url.port === "" || url.port === "5432") &&
        url.pathname === "/neondb" &&
        url.searchParams.get("sslmode") === "require"
      );
    }

    if (!isLocal) {
      return false;
    }

    return (
      url.protocol === "postgresql:" &&
      url.hostname === "127.0.0.1" &&
      url.port === "5433" &&
      url.username === "teff_local" &&
      url.pathname === "/teff_rewards_history_test" &&
      url.search === "?sslmode=disable"
    );
  } catch {
    return false;
  }
}

// Providers are independently disabled by default.
export function isLoyaltyWalletProviderEnabled(
  provider: LoyaltyWalletProvider,
): boolean {
  if (!isLoyaltyWalletEnvironmentAllowed()) {
    return false;
  }

  switch (provider) {
    case "APPLE":
      return process.env.TEFF_LOYALTY_APPLE_WALLET_ENABLED === "true";

    case "GOOGLE":
      return process.env.TEFF_LOYALTY_GOOGLE_WALLET_ENABLED === "true";

    default:
      return false;
  }
}

// Synchronization requires independent authorization.
export function isLoyaltyWalletSyncEnabled(): boolean {
  return (
    isLoyaltyWalletEnvironmentAllowed() &&
    process.env.TEFF_LOYALTY_WALLET_SYNC_ENABLED === "true" &&
    (isLoyaltyWalletProviderEnabled("APPLE") ||
      isLoyaltyWalletProviderEnabled("GOOGLE"))
  );
}
