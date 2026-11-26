import { isValidLoyaltyVerificationCode } from "./auth-security";
import { normalizeLoyaltyPhone } from "./identity-lock";

export type LoyaltyVerificationDeliveryInput = {
  challengeId: string;
  phone: string;
  code: string;
  expiresAt: Date;
};

export type LoyaltyVerificationDeliveryResult = {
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
      delivered: true,
      providerMessageId: null,
    };
  }

  // Real WhatsApp authentication delivery will be
  // connected once provider support is confirmed.

  throw new Error("LOYALTY_DELIVERY_NOT_CONFIGURED");
}
