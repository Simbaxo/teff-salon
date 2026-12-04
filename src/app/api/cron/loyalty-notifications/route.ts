import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getLoyaltyNotificationDeliveryMode } from "@/lib/loyalty/notification-delivery-config";
import { runLoyaltyNotificationDeliveryWorker } from "@/lib/loyalty/notification-delivery-worker";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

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

  // The delivery mode resolver and worker independently
  // enforce local-test and production execution safeguards.

  try {
    const mode = getLoyaltyNotificationDeliveryMode();

    if (mode === "disabled") {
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

    const { sent, accepted, ...statistics } = result;

    return Response.json(
      {
        ...statistics,

        mode,

        // Simulated outcomes must never count as real acceptance.
        simulatedAccepted: mode === "local-test" ? sent : 0,

        // WAIA acceptance is not confirmation of delivery.
        accepted: mode === "waia" ? accepted : 0,

        // Actual sending is confirmed asynchronously by receipts.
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
