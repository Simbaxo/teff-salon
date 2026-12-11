import { createLoyaltyAppleWalletSyncAdapter } from "@/lib/loyalty/apple-wallet/sync-adapter";
import { createLoyaltyGoogleWalletSyncAdapter } from "@/lib/loyalty/google-wallet/sync-adapter";
import { isLoyaltyWalletSyncEnabled } from "@/lib/loyalty/wallet-config";
import { runLoyaltyWalletSyncWorker } from "@/lib/loyalty/wallet-sync-worker";
import { prisma } from "@/lib/prisma";
import { isAuthorizedCronRequest } from "@/lib/whatsapp/cron-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const headers = {
  "Cache-Control": "private, no-store",
};

export async function GET(request: Request): Promise<Response> {
  if (!isAuthorizedCronRequest(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  }

  if (!isLoyaltyWalletSyncEnabled()) {
    return Response.json({ status: "disabled", claimed: 0 }, { headers });
  }

  try {
    const result = await runLoyaltyWalletSyncWorker(prisma, {
      APPLE: createLoyaltyAppleWalletSyncAdapter(prisma),
      GOOGLE: createLoyaltyGoogleWalletSyncAdapter(prisma),
    });

    return Response.json(result, {
      status: result.status === "incomplete" ? 503 : 200,
      headers,
    });
  } catch {
    console.warn("TEFF Rewards: Wallet sync worker unavailable.");

    return Response.json(
      { status: "failed", reason: "WALLET_SYNC_WORKER_FAILED" },
      { status: 503, headers },
    );
  }
}
