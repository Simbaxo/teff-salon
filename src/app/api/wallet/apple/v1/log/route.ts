import { limitAppleWalletWebServiceRequest } from "@/lib/loyalty/apple-wallet/web-service-rate-limit";
import { readAppleWalletDiagnosticEntryCount } from "@/lib/loyalty/apple-wallet/web-service-validation";
import { isLoyaltyWalletProviderEnabled } from "@/lib/loyalty/wallet-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function respond(status: number): Response {
  return new Response(null, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!isLoyaltyWalletProviderEnabled("APPLE")) {
    return respond(503);
  }

  const entryCount = await readAppleWalletDiagnosticEntryCount(request);

  if (entryCount === null) {
    return respond(400);
  }

  try {
    const rateLimited = await limitAppleWalletWebServiceRequest(request);
    if (rateLimited) {
      return rateLimited;
    }

    // Device diagnostics can contain sensitive information. Record only the count.
    if (process.env.NODE_ENV === "development" && entryCount > 0) {
      console.info("TEFF Rewards: Apple Wallet diagnostic batch received.", {
        entryCount,
      });
    }

    return respond(200);
  } catch {
    console.warn("TEFF Rewards: Apple Wallet diagnostic request failed.");
    return respond(503);
  }
}
