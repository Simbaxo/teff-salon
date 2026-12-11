import { timingSafeEqual } from "node:crypto";

import { prisma } from "@/lib/prisma";

import { isLoyaltyWalletSyncEnabled } from "@/lib/loyalty/wallet-config";

import { runLoyaltyWalletReconciliationWorker } from "@/lib/loyalty/wallet-reconciliation-worker";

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
  // Authenticate before checking flags or accessing the database.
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

  // Independent reconciliation authorization.
  // Disabled unless explicitly enabled.
  if (
    process.env.TEFF_LOYALTY_WALLET_RECONCILIATION_ENABLED !== "true" ||
    !isLoyaltyWalletSyncEnabled()
  ) {
    return Response.json(
      {
        status: "disabled",
        evaluated: 0,
        scheduled: 0,
      },
      { headers },
    );
  }

  try {
    // The worker independently verifies database identity
    // and enforces bounded reconciliation processing.
    const result = await runLoyaltyWalletReconciliationWorker(prisma);

    return Response.json(result, {
      status: result.status === "incomplete" ? 503 : 200,
      headers,
    });
  } catch {
    // Never expose customer data, credentials or database errors.
    console.warn("TEFF Rewards: Wallet reconciliation worker unavailable.");

    return Response.json(
      {
        status: "failed",
        reason: "WALLET_RECONCILIATION_WORKER_FAILED",
        evaluated: 0,
        scheduled: 0,
      },
      {
        status: 503,
        headers,
      },
    );
  }
}
