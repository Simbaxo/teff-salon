import type { LoyaltyNotificationType } from "@/generated/prisma/client";

export const LOYALTY_WHATSAPP_TEMPLATE_TYPES = [
  "WELCOME",
  "REWARD_UNLOCKED",
  "REWARD_EXPIRING_7_DAYS",
  "STAMPS_EXPIRING_30_DAYS",
] as const satisfies readonly LoyaltyNotificationType[];

export type LoyaltyWhatsAppTemplateType =
  (typeof LOYALTY_WHATSAPP_TEMPLATE_TYPES)[number];

export type LoyaltyNotificationDeliveryMode = "disabled" | "local-test";

export const LOYALTY_NOTIFICATION_DELIVERY_LIMITS = {
  batchSize: 20,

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

  // Real provider delivery is deliberately
  // unavailable until production readiness.

  throw new Error("LOYALTY_NOTIFICATION_DELIVERY_NOT_CONFIGURED");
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
