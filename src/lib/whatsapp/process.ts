import { prisma } from "@/lib/prisma";
import { validateWhatsAppNotification } from "@/lib/whatsapp/validate";
import { buildWhatsAppTemplateComponents } from "./message";
import { sendWaiaTemplate, WaiaRequestError } from "./waia-client";
import { getWaiaConfig } from "./waia-config";
import {
  claimNextWhatsAppNotification,
  recordWhatsAppDeliveryFailure,
  recordWhatsAppProviderAcceptance,
  recoverStuckWhatsAppNotifications,
  validateClaimedWhatsAppNotification,
} from "./worker";

type WhatsAppWorkerPreview = {
  status: "disabled" | "empty" | "ready" | "invalid";
  processed: number;
  sent: number;
  reason?: string;
};

export async function previewWhatsAppWorker(): Promise<WhatsAppWorkerPreview> {
  // Never access the queue unless explicitly enabled.
  if (process.env.TEFF_WHATSAPP_QUEUE_ENABLED !== "true") {
    return {
      status: "disabled",
      processed: 0,
      sent: 0,
    };
  }

  const now = new Date();

  // Read-only preview: no claiming or status changes.
  const notification = await prisma.whatsAppNotification.findFirst({
    where: {
      status: "PENDING",
      scheduledFor: {
        lte: now,
      },
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      attempts: {
        lt: 3,
      },
    },
    orderBy: [{ scheduledFor: "asc" }, { id: "asc" }],
  });

  if (!notification) {
    return {
      status: "empty",
      processed: 0,
      sent: 0,
    };
  }

  const validation = await validateWhatsAppNotification(notification);

  if (!validation.valid) {
    return {
      status: "invalid",
      processed: 0,
      sent: 0,
      reason: validation.reason,
    };
  }

  return {
    status: "ready",
    processed: 0,
    sent: 0,
  };
}
export async function processNextWhatsAppNotification({
  recoverStuck = false,
}: { recoverStuck?: boolean } = {}) {
  if (
    process.env.TEFF_WHATSAPP_QUEUE_ENABLED !== "true" ||
    process.env.TEFF_WHATSAPP_SENDING_ENABLED !== "true"
  ) {
    return { status: "disabled" } as const;
  }

  const sendMode = process.env.TEFF_WHATSAPP_SEND_MODE;
  let testRecipient: string | undefined;

  if (sendMode === "test") {
    const configuredPhone = process.env.TEFF_WHATSAPP_TEST_RECIPIENT?.trim();

    if (!configuredPhone || !/^\+[1-9]\d{7,14}$/.test(configuredPhone)) {
      return { status: "disabled" } as const;
    }

    testRecipient = configuredPhone;
  } else if (sendMode !== "live" || process.env.VERCEL_ENV !== "production") {
    return { status: "disabled" } as const;
  }

  const cutoffValue = process.env.TEFF_WHATSAPP_SEND_NOT_BEFORE ?? "";
  const sendNotBefore = new Date(cutoffValue);

  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(cutoffValue) ||
    !Number.isFinite(sendNotBefore.getTime()) ||
    sendNotBefore > new Date()
  ) {
    return { status: "disabled" } as const;
  }

  // Check provider configuration before claiming a job.
  const config = getWaiaConfig();
  if (recoverStuck) {
    await recoverStuckWhatsAppNotifications(sendNotBefore, testRecipient);
  }
  const notification = await claimNextWhatsAppNotification(
    sendNotBefore,
    testRecipient,
  );

  if (!notification) {
    return { status: "empty" } as const;
  }

  const { id, lockToken, providerRequestId } = notification;

  if (!lockToken) {
    return { status: "claim-lost" } as const;
  }

  const valid = await validateClaimedWhatsAppNotification(notification);

  if (!valid) {
    return { status: "invalid" } as const;
  }

  const components = await buildWhatsAppTemplateComponents(notification);

  if (!providerRequestId || !components) {
    const recorded = await recordWhatsAppDeliveryFailure(
      id,
      lockToken,
      "DELIVERY_CONFIGURATION_ERROR",
      false,
    );

    return { status: recorded ? "failed" : "claim-lost" } as const;
  }

  let providerMessageId: string;

  try {
    const result = await sendWaiaTemplate({
      phone: notification.recipientPhone,
      template: config.templates[notification.type],
      language: config.language,
      idempotencyKey: providerRequestId,
      components,
    });

    providerMessageId = result.providerMessageId;
  } catch (error) {
    const providerError = error instanceof WaiaRequestError ? error : null;
    const rateLimited = providerError?.httpStatus === 429;
    const reason = providerError?.outcomeUncertain
      ? "PROVIDER_TIMEOUT_UNCERTAIN"
      : rateLimited
        ? "PROVIDER_RATE_LIMITED"
        : providerError
          ? "PROVIDER_REJECTED"
          : "DELIVERY_CONFIGURATION_ERROR";

    const recorded = await recordWhatsAppDeliveryFailure(
      id,
      lockToken,
      reason,
      rateLimited,
    );

    return { status: recorded ? "provider-error" : "claim-lost" } as const;
  }

  // A database error here must not turn an accepted send into a retry.
  const recorded = await recordWhatsAppProviderAcceptance(
    id,
    lockToken,
    providerMessageId,
  );

  return { status: recorded ? "accepted" : "claim-lost" } as const;
}
