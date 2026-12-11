import { Prisma } from "@/generated/prisma/client";
import { discoverLoyaltyAppleWalletUpdates } from "@/lib/loyalty/apple-wallet/update-discovery";
import { parseAppleWalletUpdateTag } from "@/lib/loyalty/apple-wallet/update-tags";
import { isConfiguredAppleWalletPassType } from "@/lib/loyalty/apple-wallet/web-service-auth";
import { limitAppleWalletWebServiceRequest } from "@/lib/loyalty/apple-wallet/web-service-rate-limit";
import { isValidAppleWalletDeviceIdentifier } from "@/lib/loyalty/apple-wallet/web-service-validation";
import { isLoyaltyWalletProviderEnabled } from "@/lib/loyalty/wallet-config";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const responseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
};

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  maxWait: 5000,
  timeout: 10000,
};

type DiscoveryRouteContext = {
  params: Promise<{
    deviceLibraryIdentifier: string;
    passTypeIdentifier: string;
  }>;
};

function respond(status: number): Response {
  return new Response(null, { status, headers: responseHeaders });
}

export async function GET(
  request: Request,
  context: DiscoveryRouteContext,
): Promise<Response> {
  if (!isLoyaltyWalletProviderEnabled("APPLE")) {
    return respond(503);
  }

  try {
    const { deviceLibraryIdentifier, passTypeIdentifier } =
      await context.params;
    const cursors = new URL(request.url).searchParams.getAll(
      "passesUpdatedSince",
    );
    const passesUpdatedSince = cursors[0] ?? null;

    if (
      !isValidAppleWalletDeviceIdentifier(deviceLibraryIdentifier) ||
      !isConfiguredAppleWalletPassType(passTypeIdentifier) ||
      cursors.length > 1 ||
      (passesUpdatedSince !== null &&
        parseAppleWalletUpdateTag(passesUpdatedSince) === null)
    ) {
      return respond(400);
    }

    const rateLimited = await limitAppleWalletWebServiceRequest(request);
    if (rateLimited) {
      return rateLimited;
    }

    // Discovery reads the update counter and registrations from one snapshot.
    const result = await prisma.$transaction(
      (tx) =>
        discoverLoyaltyAppleWalletUpdates(tx, {
          deviceLibraryIdentifier,
          passTypeIdentifier,
          passesUpdatedSince,
        }),
      transactionOptions,
    );

    switch (result.status) {
      case "UPDATED":
        return Response.json(
          {
            serialNumbers: result.serialNumbers,
            lastUpdated: result.lastUpdated,
          },
          { headers: responseHeaders },
        );
      case "NO_UPDATES":
        return respond(204);
      case "INVALID_REQUEST":
        return respond(400);
      case "DISABLED":
        return respond(503);
    }
  } catch {
    console.warn("TEFF Rewards: Apple Wallet update discovery failed.");
    return respond(503);
  }
}
