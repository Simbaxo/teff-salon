import { timingSafeEqual } from "node:crypto";

import { prisma } from "@/lib/prisma";

import { runLoyaltyReminderMaintenance } from "@/lib/loyalty/notification-reminder-runner";
import { isLoyaltyBirthdayCampaignEnabled } from "@/lib/loyalty/birthday";
import { runLoyaltyBirthdayRewards } from "@/lib/loyalty/birthday-reward-runner";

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
      {
        error: "Unauthorized",
      },
      {
        status: 401,
        headers,
      },
    );
  }

  // Reminder maintenance is independently
  // controlled and disabled by default.

  const remindersEnabled = process.env.TEFF_LOYALTY_REMINDERS_ENABLED === "true";
  const birthdaysEnabled = isLoyaltyBirthdayCampaignEnabled();

  if (!remindersEnabled && !birthdaysEnabled) {
    return Response.json(
      {
        status: "disabled",

        processed: 0,
        created: 0,
        sent: 0,
      },
      { headers },
    );
  }

  // Allow production execution only on Vercel production.
  // Local development and testing retain database isolation.

  const isProduction =
    process.env.NODE_ENV === "production" &&
    process.env.VERCEL === "1" &&
    process.env.VERCEL_ENV === "production" &&
    process.env.VERCEL_TARGET_ENV === "production";

  const isLocal =
    process.env.VERCEL !== "1" &&
    !process.env.VERCEL_ENV &&
    !process.env.VERCEL_TARGET_ENV &&
    (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test");

  if (!isProduction && !isLocal) {
    return Response.json(
      {
        status: "unavailable",
        reason: "ENVIRONMENT_NOT_ALLOWED",
        sent: 0,
      },
      {
        status: 503,
        headers,
      },
    );
  }

  try {
    // Local execution must never connect to Neon.
    if (isLocal) {
      const url = new URL(process.env.DATABASE_URL ?? "");

      if (
        url.protocol !== "postgresql:" ||
        url.hostname !== "127.0.0.1" ||
        url.port !== "5433" ||
        url.username !== "teff_local" ||
        url.pathname !== "/teff_rewards_history_test" ||
        url.search !== "?sslmode=disable"
      ) {
        throw new Error("LOYALTY_REMINDER_DATABASE_NOT_ALLOWED");
      }

      const identity = await prisma.$queryRaw<{ database: string }[]>`
      SELECT current_database() AS database
    `;

      if (identity[0]?.database !== "teff_rewards_history_test") {
        throw new Error("LOYALTY_REMINDER_DATABASE_MISMATCH");
      }
    }

    const birthdays = birthdaysEnabled ? await runLoyaltyBirthdayRewards(prisma) : undefined;
    const result = remindersEnabled ? await runLoyaltyReminderMaintenance(prisma) : undefined;
    const successful =
      (!result || result.successful) &&
      (!birthdays || (birthdays.completed && birthdays.failed === 0));

    return Response.json(
      {
        status: successful ? "completed" : "incomplete",

        ...result,
        successful,
        birthdays,

        // Maintenance creates notification
        // records but never sends messages.

        sent: 0,
      },
      {
        status: successful ? 200 : 503,
        headers,
      },
    );
  } catch {
    console.warn("TEFF Rewards: Reminder maintenance failed.");
    return Response.json(
      {
        status: "failed",

        reason: "REMINDER_MAINTENANCE_FAILED",

        sent: 0,
      },
      {
        status: 503,
        headers,
      },
    );
  }
}
