import type { WhatsAppNotificationStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isAuthorizedWaiaWebhook } from "@/lib/whatsapp/waia-webhook-auth";
import { recordLoyaltyWaiaReceipt } from "@/lib/loyalty/notification-waia-receipts";

export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

type Transition = {
  from: WhatsAppNotificationStatus[];
  to: WhatsAppNotificationStatus;
  timestamp?: "sentAt" | "deliveredAt" | "readAt";
  error?: string;
};

const transitions = new Map<string, Transition>([
  ["sent", { from: ["ACCEPTED"], to: "SENT", timestamp: "sentAt" }],
  [
    "delivered",
    { from: ["ACCEPTED", "SENT"], to: "DELIVERED", timestamp: "deliveredAt" },
  ],
  [
    "read",
    {
      from: ["ACCEPTED", "SENT", "DELIVERED"],
      to: "READ",
      timestamp: "readAt",
    },
  ],
  [
    "failed",
    { from: ["ACCEPTED", "SENT"], to: "FAILED", error: "WAIA_DELIVERY_FAILED" },
  ],
  [
    "held",
    { from: ["ACCEPTED", "SENT"], to: "FAILED", error: "WAIA_DELIVERY_HELD" },
  ],
]);

type WaiaEvent = {
  type?: unknown;
  createdAt?: unknown;
  connection?: { id?: unknown };
  data?: {
    origin?: unknown;
    status?: unknown;
    connectMessageId?: unknown;
    messageId?: unknown;
    timestamp?: unknown;
  };
};

export async function POST(request: Request) {
  const secret = process.env.WAIA_WEBHOOK_SECRET;
  const connectionId = process.env.WAIA_CONNECTION_ID?.trim();

  if (!secret || !connectionId) {
    return new Response(null, { status: 503, headers });
  }

  const raw = Buffer.from(await request.arrayBuffer());

  if (raw.length > 64 * 1024) {
    return new Response(null, { status: 413, headers });
  }

  if (!isAuthorizedWaiaWebhook(request.headers, raw, secret)) {
    return new Response(null, { status: 401, headers });
  }

  let event: WaiaEvent | null;
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch {
    return new Response(null, { status: 400, headers });
  }

  const data = event?.data;

  if (
    event?.type !== "message.status" ||
    event.connection?.id !== connectionId ||
    data?.origin !== "api" ||
    typeof data.status !== "string"
  ) {
    return new Response(null, { status: 204, headers });
  }

  const transition = transitions.get(data.status);
  const providerMessageId = data.connectMessageId ?? data.messageId;

  if (
    !transition ||
    typeof providerMessageId !== "string" ||
    !/^msg_[A-Za-z0-9_-]{1,128}$/.test(providerMessageId)
  ) {
    return new Response(null, { status: 204, headers });
  }

  const eventTime =
    typeof event.createdAt === "string" ? Date.parse(event.createdAt) : NaN;
  const receiptTime =
    typeof data.timestamp === "string" ? Date.parse(data.timestamp) : NaN;
  const occurredAt = new Date(
    Number.isFinite(receiptTime)
      ? receiptTime
      : Number.isFinite(eventTime)
        ? eventTime
        : Date.now(),
  );

  try {
    const updated = await prisma.whatsAppNotification.updateMany({
      where: {
        providerMessageId,
        status: { in: transition.from },
      },
      data: {
        status: transition.to,
        lastError: transition.error ?? null,
        ...(transition.timestamp ? { [transition.timestamp]: occurredAt } : {}),
      },
    });

    // Preserve the existing appointment notification pipeline.
    if (updated.count > 0) {
      return new Response(null, { status: 204, headers });
    }

    // A duplicate or out-of-order appointment receipt may
    // match an existing notification without changing its status.
    const existing = await prisma.whatsAppNotification.findUnique({
      where: { providerMessageId },
      select: { id: true },
    });

    if (existing) {
      return new Response(null, { status: 204, headers });
    }

    // Route unmatched appointment receipts to TEFF Rewards.
    const loyaltyReceipt = await recordLoyaltyWaiaReceipt(prisma, {
      providerMessageId,
      status: data.status,
      occurredAt,
    });

    if (loyaltyReceipt.matched) {
      return new Response(null, { status: 204, headers });
    }

    // Allow the first WAIA retry to reconcile early receipts.
    // Older unmatched events are acknowledged to avoid
    // exhausting webhook retries for untracked messages.
    const receiptAgeMs = Date.now() - occurredAt.getTime();

    if (
      (Number.isFinite(eventTime) || Number.isFinite(receiptTime)) &&
      receiptAgeMs >= -60_000 &&
      receiptAgeMs < 120_000
    ) {
      return new Response(null, { status: 503, headers });
    }

    return new Response(null, { status: 204, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
