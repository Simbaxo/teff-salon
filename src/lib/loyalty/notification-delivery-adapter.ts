import {
  getLoyaltyNotificationDeliveryMode,
  isLocalLoyaltyNotificationDeliveryAllowed,
  LOYALTY_NOTIFICATION_DELIVERY_LIMITS,
  type LoyaltyWhatsAppTemplateType,
  isLoyaltyWhatsAppTemplateType,
} from "./notification-delivery-config";
import { normalizeLoyaltyPhone } from "./identity-lock";
import type { LoyaltyWaiaTemplateInput } from "./notification-waia-templates";
import { deliverLoyaltyNotificationViaWaia } from "./notification-waia-provider";

export type LoyaltyDeliveryFailureReason =
  | "PROVIDER_RATE_LIMITED"
  | "PROVIDER_TEMPORARY_ERROR"
  | "PROVIDER_REJECTED"
  | "PROVIDER_TIMEOUT_UNCERTAIN"
  | "DELIVERY_CONFIGURATION_ERROR"
  | "PROCESSING_TIMEOUT_UNCERTAIN";

export type LoyaltyNotificationDeliveryInput = {
  notificationId: number;
  type: LoyaltyWhatsAppTemplateType;

  recipientPhone: string;

  title: string;
  message: string;
  actionUrl: string | null;

  templateInput: LoyaltyWaiaTemplateInput;

  idempotencyKey: string;
};

export type LoyaltyNotificationDeliveryResult =
  | {
      accepted: true;
      providerMessageId: string;
    }
  | {
      accepted: false;
      reason: LoyaltyDeliveryFailureReason;
      retryable: boolean;
    };

type LocalDeliveryHandler = (
  input: LoyaltyNotificationDeliveryInput,
) => Promise<LoyaltyNotificationDeliveryResult>;

let localDeliveryHandler: LocalDeliveryHandler | null = null;

const safeRetryReasons = new Set<LoyaltyDeliveryFailureReason>([
  "PROVIDER_RATE_LIMITED",
  "PROVIDER_TEMPORARY_ERROR",
]);

const allowedFailureReasons = new Set<LoyaltyDeliveryFailureReason>([
  "PROVIDER_RATE_LIMITED",
  "PROVIDER_TEMPORARY_ERROR",
  "PROVIDER_REJECTED",
  "PROVIDER_TIMEOUT_UNCERTAIN",
  "DELIVERY_CONFIGURATION_ERROR",
  "PROCESSING_TIMEOUT_UNCERTAIN",
]);

function failure(
  reason: LoyaltyDeliveryFailureReason,
  retryable = false,
): LoyaltyNotificationDeliveryResult {
  return {
    accepted: false,
    reason,
    retryable: retryable && safeRetryReasons.has(reason),
  };
}

export function registerLocalNotificationDeliveryHandler(
  handler: LocalDeliveryHandler,
): void {
  if (
    !isLocalLoyaltyNotificationDeliveryAllowed() ||
    typeof handler !== "function"
  ) {
    throw new Error("LOYALTY_UNSAFE_NOTIFICATION_DELIVERY");
  }

  localDeliveryHandler = handler;
}

export function clearLocalNotificationDeliveryHandler(): void {
  localDeliveryHandler = null;
}

// Deliver outside database transactions.
//
// Supports isolated local simulation and explicitly
// authorized WAIA production delivery.
//
// An accepted response does not mean that the
// message was delivered or read by the customer.

export async function deliverLoyaltyNotification(
  input: LoyaltyNotificationDeliveryInput,
): Promise<LoyaltyNotificationDeliveryResult> {
  if (
    !Number.isSafeInteger(input.notificationId) ||
    input.notificationId <= 0 ||
    input.notificationId > 2_147_483_647 ||
    !isLoyaltyWhatsAppTemplateType(input.type) ||
    input.templateInput?.type !== input.type ||
    normalizeLoyaltyPhone(input.recipientPhone) !== input.recipientPhone ||
    typeof input.title !== "string" ||
    !input.title.trim() ||
    typeof input.message !== "string" ||
    !input.message.trim() ||
    typeof input.idempotencyKey !== "string" ||
    !input.idempotencyKey.trim()
  ) {
    return failure("DELIVERY_CONFIGURATION_ERROR");
  }

  const mode = getLoyaltyNotificationDeliveryMode();

  // The WAIA client enforces its own request timeout.
  if (mode === "waia") {
    return deliverLoyaltyNotificationViaWaia(input);
  }

  if (
    mode !== "local-test" ||
    !isLocalLoyaltyNotificationDeliveryAllowed() ||
    !localDeliveryHandler
  ) {
    return failure("DELIVERY_CONFIGURATION_ERROR");
  }

  const handler = localDeliveryHandler;

  let timeout: ReturnType<typeof setTimeout> | undefined;

  try {
    const result = await Promise.race([
      handler(input),

      new Promise<LoyaltyNotificationDeliveryResult>((resolve) => {
        timeout = setTimeout(
          () => resolve(failure("PROVIDER_TIMEOUT_UNCERTAIN")),
          LOYALTY_NOTIFICATION_DELIVERY_LIMITS.providerTimeoutMs,
        );
      }),
    ]);

    if (result.accepted === true) {
      if (
        typeof result.providerMessageId !== "string" ||
        !result.providerMessageId.startsWith("local-test:") ||
        result.providerMessageId.length > 255
      ) {
        return failure("PROVIDER_TIMEOUT_UNCERTAIN");
      }

      return {
        accepted: true,
        providerMessageId: result.providerMessageId,
      };
    }

    if (
      result.accepted !== false ||
      !allowedFailureReasons.has(result.reason)
    ) {
      return failure("PROVIDER_TIMEOUT_UNCERTAIN");
    }

    return failure(result.reason, result.retryable === true);
  } catch {
    // An unexpected exception does not prove
    // that the provider rejected the message.

    return failure("PROVIDER_TIMEOUT_UNCERTAIN");
  } finally {
    if (timeout !== undefined) {
      clearTimeout(timeout);
    }
  }
}
