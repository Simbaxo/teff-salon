import { sendWaiaTemplate, WaiaRequestError } from "@/lib/whatsapp/waia-client";
import { getWaiaConnectionConfig } from "@/lib/whatsapp/waia-config";
import { isWaiaLoyaltyNotificationDeliveryAllowed } from "./notification-delivery-config";
import { buildLoyaltyWaiaTemplate } from "./notification-waia-templates";
import { buildLoyaltyWaiaIdempotencyKey } from "./notification-waia-idempotency";
import type {
  LoyaltyNotificationDeliveryInput,
  LoyaltyNotificationDeliveryResult,
} from "./notification-delivery-adapter";

export async function deliverLoyaltyNotificationViaWaia(
  input: LoyaltyNotificationDeliveryInput,
): Promise<LoyaltyNotificationDeliveryResult> {
  // Require explicit activation of live Rewards delivery.
  if (!isWaiaLoyaltyNotificationDeliveryAllowed()) {
    return {
      accepted: false,
      reason: "DELIVERY_CONFIGURATION_ERROR",
      retryable: false,
    };
  }

  let request: Parameters<typeof sendWaiaTemplate>[0];

  try {
    // Validate configuration before making an external request.
    getWaiaConnectionConfig();

    if (input.type !== input.templateInput.type) {
      throw new Error("LOYALTY_WAIA_TEMPLATE_TYPE_MISMATCH");
    }

    const template = buildLoyaltyWaiaTemplate(input.templateInput);

    request = {
      phone: input.recipientPhone,
      template: template.template,
      language: template.language,
      components: template.components,

      // Keep the provider key stable across delivery attempts.
      idempotencyKey: buildLoyaltyWaiaIdempotencyKey(input.idempotencyKey),
    };
  } catch {
    return {
      accepted: false,
      reason: "DELIVERY_CONFIGURATION_ERROR",
      retryable: false,
    };
  }

  try {
    const result = await sendWaiaTemplate(request);

    return {
      accepted: true,
      providerMessageId: result.providerMessageId,
    };
  } catch (error) {
    if (error instanceof WaiaRequestError) {
      // Never automatically resend an uncertain request.
      if (error.outcomeUncertain) {
        return {
          accepted: false,
          reason: "PROVIDER_TIMEOUT_UNCERTAIN",
          retryable: false,
        };
      }

      if (error.httpStatus === 429) {
        return {
          accepted: false,
          reason: "PROVIDER_RATE_LIMITED",
          retryable: true,
        };
      }

      if (
        error.httpStatus === 401 ||
        error.httpStatus === 402 ||
        error.httpStatus === 403 ||
        error.code === "WAIA_INVALID_MESSAGE_INPUT"
      ) {
        return {
          accepted: false,
          reason: "DELIVERY_CONFIGURATION_ERROR",
          retryable: false,
        };
      }

      return {
        accepted: false,
        reason: "PROVIDER_REJECTED",
        retryable: false,
      };
    }

    // Unexpected exceptions cannot establish provider rejection.
    return {
      accepted: false,
      reason: "PROVIDER_TIMEOUT_UNCERTAIN",
      retryable: false,
    };
  }
}
