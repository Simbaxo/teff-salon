import { isValidLoyaltyVerificationCode } from "./auth-security";
import { normalizeLoyaltyPhone } from "./identity-lock";
import { getWaiaAuthenticationConfig } from "@/lib/whatsapp/waia-config";
import { sendWaiaTemplate } from "@/lib/whatsapp/waia-client";

export type LoyaltyVerificationDeliveryInput = {
  challengeId: string;
  phone: string;
  code: string;
  expiresAt: Date;
};

export type LoyaltyVerificationDeliveryResult = {
  accepted: boolean;
  delivered: boolean;
  providerMessageId: string | null;
};

type LocalDeliveryHandler = (
  input: LoyaltyVerificationDeliveryInput,
) => Promise<void>;

let localDeliveryHandler: LocalDeliveryHandler | null = null;

// Local testing must never use a remote database.

function isLocalTestDeliveryAllowed(): boolean {
  if (
    process.env.NODE_ENV !== "test" ||
    process.env.TEFF_LOYALTY_DELIVERY_MODE !== "local-test"
  ) {
    return false;
  }

  try {
    const url = new URL(process.env.DATABASE_URL ?? "");

    return (
      url.protocol === "postgresql:" &&
      url.hostname === "127.0.0.1" &&
      url.port === "5433" &&
      ["/teff_rewards_test", "/teff_rewards_history_test"].includes(
        url.pathname,
      ) &&
      url.username === "teff_local" &&
      url.search === "?sslmode=disable"
    );
  } catch {
    return false;
  }
}

// Register a temporary delivery handler for
// isolated integration testing only.

export function registerLocalLoyaltyDeliveryHandler(
  handler: LocalDeliveryHandler,
): void {
  if (!isLocalTestDeliveryAllowed()) {
    throw new Error("LOYALTY_UNSAFE_TEST_DELIVERY");
  }

  localDeliveryHandler = handler;
}

export function clearLocalLoyaltyDeliveryHandler(): void {
  localDeliveryHandler = null;
}

// Deliver verification codes outside database
// transactions.
//
// Never return verification codes to public clients
// or write them into application logs.

export async function deliverLoyaltyVerification(
  input: LoyaltyVerificationDeliveryInput,
): Promise<LoyaltyVerificationDeliveryResult> {
  if (
    !input.challengeId ||
    normalizeLoyaltyPhone(input.phone) !== input.phone ||
    !isValidLoyaltyVerificationCode(input.code) ||
    !(input.expiresAt instanceof Date) ||
    !Number.isFinite(input.expiresAt.getTime()) ||
    input.expiresAt <= new Date()
  ) {
    throw new Error("LOYALTY_INVALID_DELIVERY_INPUT");
  }

  const mode = process.env.TEFF_LOYALTY_DELIVERY_MODE ?? "disabled";

  if (mode === "local-test") {
    if (!isLocalTestDeliveryAllowed() || !localDeliveryHandler) {
      throw new Error("LOYALTY_UNSAFE_TEST_DELIVERY");
    }

    await localDeliveryHandler(input);

    return {
      accepted: true,
      delivered: true,
      providerMessageId: null,
    };
  }

  // Live WhatsApp authentication through WAIA.
  // Use the challenge UUID to prevent duplicate sends.

  if (mode === "waia") {
    const isProduction =
      process.env.NODE_ENV === "production" &&
      process.env.VERCEL === "1" &&
      process.env.VERCEL_ENV === "production" &&
      process.env.VERCEL_TARGET_ENV === "production";

    const isLocal =
      process.env.VERCEL !== "1" &&
      !process.env.VERCEL_ENV &&
      !process.env.VERCEL_TARGET_ENV &&
      (process.env.NODE_ENV === "development" ||
        process.env.NODE_ENV === "test");

    // Never send live OTP messages from preview
    // deployments or unrecognized environments.
    if (!isProduction && !isLocal) {
      throw new Error("LOYALTY_WAIA_ENVIRONMENT_NOT_ALLOWED");
    }

    // Local live testing is restricted to an approved phone.
    if (isLocal) {
      const allowedPhone = normalizeLoyaltyPhone(
        process.env.TEFF_LOYALTY_WAIA_TEST_PHONE ?? "",
      );

      if (!allowedPhone || input.phone !== allowedPhone) {
        throw new Error("LOYALTY_WAIA_TEST_RECIPIENT_NOT_ALLOWED");
      }
    }

    const config = getWaiaAuthenticationConfig();

    const result = await sendWaiaTemplate({
      phone: input.phone,
      template: config.template,
      language: config.language,
      idempotencyKey: input.challengeId,

      // Meta Authentication templates require the
      // same verification code in both components.
      components: [
        {
          type: "body",
          parameters: [
            {
              type: "text",
              text: input.code,
            },
          ],
        },
        {
          type: "button",
          sub_type: "url",
          index: "0",
          parameters: [
            {
              type: "text",
              text: input.code,
            },
          ],
        },
      ],
    });

    return {
      accepted: true,
      delivered: false,
      providerMessageId: result.providerMessageId,
    };
  }

  throw new Error("LOYALTY_DELIVERY_NOT_CONFIGURED");
}
