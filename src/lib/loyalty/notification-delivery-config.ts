import type { LoyaltyNotificationType } from "@/generated/prisma/client";

export const LOYALTY_WHATSAPP_TEMPLATE_TYPES = [
  "WELCOME",
  "REWARD_UNLOCKED",
  "BIRTHDAY_REWARD",
  "REWARD_EXPIRING_7_DAYS",
  "STAMPS_EXPIRING_30_DAYS",
] as const satisfies readonly LoyaltyNotificationType[];

export type LoyaltyWhatsAppTemplateType =
  (typeof LOYALTY_WHATSAPP_TEMPLATE_TYPES)[number];

export type LoyaltyNotificationDeliveryMode =
  | "disabled"
  | "local-test"
  | "waia";

export const LOYALTY_NOTIFICATION_DELIVERY_LIMITS = {
  batchSize: 5,

  // Stop claiming new notifications before the function times out.
  executionBudgetMs: 30_000,

  maxAttempts: 3,

  lockTimeoutMinutes: 15,

  retryDelayMinutes: [1, 5],

  providerTimeoutMs: 10000,
} as const;

export function getLoyaltyNotificationDeliveryMode(): LoyaltyNotificationDeliveryMode {
  const mode =
    process.env.TEFF_LOYALTY_NOTIFICATION_DELIVERY_MODE ?? "disabled";

  if (mode === "disabled") {
    return "disabled";
  }

  if (mode === "local-test") {
    if (!isLocalLoyaltyNotificationDeliveryAllowed()) {
      throw new Error("LOYALTY_UNSAFE_NOTIFICATION_DELIVERY");
    }

    return "local-test";
  }

  if (mode === "waia") {
    if (!isWaiaLoyaltyNotificationDeliveryAllowed()) {
      throw new Error("LOYALTY_UNSAFE_WAIA_NOTIFICATION_DELIVERY");
    }

    return "waia";
  }

  throw new Error("LOYALTY_NOTIFICATION_DELIVERY_NOT_CONFIGURED");
}

// Live Rewards delivery is restricted to explicitly enabled
// Vercel production deployments.
export function isWaiaLoyaltyNotificationDeliveryAllowed(): boolean {
  return (
    process.env.TEFF_LOYALTY_NOTIFICATION_DELIVERY_MODE === "waia" &&
    process.env.TEFF_LOYALTY_WHATSAPP_SEND_ENABLED === "true" &&
    process.env.TEFF_LOYALTY_NOTIFICATION_WORKER_ENABLED === "true" &&
    process.env.NODE_ENV === "production" &&
    process.env.VERCEL === "1" &&
    process.env.VERCEL_ENV === "production" &&
    process.env.VERCEL_TARGET_ENV === "production"
  );
}

// Prevent live Rewards delivery against an unintended database.
export function isWaiaLoyaltyDatabaseAllowed(): boolean {
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");

    const expectedHost =
      "ep-misty-bird-ax2o1u0v-pooler.c-4.us-east-2.aws.neon.tech";

    return (
      url.protocol === "postgresql:" &&
      url.hostname === expectedHost &&
      (url.port === "" || url.port === "5432") &&
      url.pathname === "/neondb" &&
      url.searchParams.get("sslmode") === "require"
    );
  } catch {
    return false;
  }
}

export function isLocalLoyaltyNotificationDeliveryAllowed(): boolean {
  if (
    process.env.NODE_ENV !== "test" ||
    process.env.TEFF_LOYALTY_NOTIFICATION_DELIVERY_MODE !== "local-test"
  ) {
    return false;
  }

  try {
    const url = new URL(process.env.DATABASE_URL ?? "");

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

export function isLoyaltyWhatsAppTemplateType(
  type: LoyaltyNotificationType,
): type is LoyaltyWhatsAppTemplateType {
  return LOYALTY_WHATSAPP_TEMPLATE_TYPES.some((allowed) => allowed === type);
}
