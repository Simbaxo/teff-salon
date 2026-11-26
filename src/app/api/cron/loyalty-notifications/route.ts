import { timingSafeEqual } from "node:crypto";

import { prisma } from "@/lib/prisma";

import {
  getLoyaltyNotificationDeliveryMode,
  isLocalLoyaltyNotificationDeliveryAllowed,
} from "@/lib/loyalty/notification-delivery-config";

import { runLoyaltyNotificationDeliveryWorker } from "@/lib/loyalty/notification-delivery-worker";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = {
  "Cache-Control": "private, no-store",
};

function isAuthorizedCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;

  if (!secret || secret.length < 32) {
    return false;
  }

  const authorization = request.headers.get("authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return false;
  }

  const expected = Buffer.from(`Bearer ${secret}`);

  const provided = Buffer.from(authorization);

  return (
    expected.length === provided.length && timingSafeEqual(expected, provided)
  );
}

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return Response.json(
      { error: "Unauthorized" },
      {
        status: 401,
        headers,
      },
    );
  }

  // Independent execution flag.
  // Disabled unless explicitly enabled.

  if (process.env.TEFF_LOYALTY_NOTIFICATION_WORKER_ENABLED !== "true") {
    return Response.json(
      {
        status: "disabled",
        processed: 0,
        sent: 0,
      },
      { headers },
    );
  }

  // Production delivery is not supported yet.

  if (
    process.env.NODE_ENV !== "test" ||
    !isLocalLoyaltyNotificationDeliveryAllowed()
  ) {
    return Response.json(
      {
        status: "unavailable",
        reason: "DELIVERY_NOT_ENABLED",
        sent: 0,
      },
      {
        status: 503,
        headers,
      },
    );
  }

  try {
    const mode = getLoyaltyNotificationDeliveryMode();

    if (mode !== "local-test") {
      return Response.json(
        {
          status: "disabled",
          processed: 0,
          sent: 0,
        },
        { headers },
      );
    }

    // The worker independently validates
    // the actual database identity.

    const result = await runLoyaltyNotificationDeliveryWorker(prisma);

    const { sent: simulatedAccepted, ...statistics } = result;

    return Response.json(
      {
        ...statistics,

        mode: "local-test",

        simulatedAccepted,

        // Never report simulated provider
        // acceptance as real message delivery.

        sent: 0,
      },
      {
        status: result.status === "incomplete" ? 503 : 200,

        headers,
      },
    );
  } catch {
    console.warn("TEFF Rewards: Notification worker unavailable.");

    return Response.json(
      {
        status: "failed",
        reason: "NOTIFICATION_WORKER_FAILED",
        sent: 0,
      },
      {
        status: 503,
        headers,
      },
    );
  }
}
