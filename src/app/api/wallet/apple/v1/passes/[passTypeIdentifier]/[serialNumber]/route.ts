import { Prisma } from "@/generated/prisma/client";
import { generateLoyaltyAppleWalletPass } from "@/lib/loyalty/apple-wallet/pass-generator";
import {
  authenticateLoyaltyAppleWalletPass,
  isConfiguredAppleWalletPassType,
  parseAppleWalletAuthorization,
} from "@/lib/loyalty/apple-wallet/web-service-auth";
import { isLoyaltyWalletProviderEnabled } from "@/lib/loyalty/wallet-config";
import { hashLoyaltyWalletContent } from "@/lib/loyalty/wallet-content";
import {
  hashAppleWalletAuthenticationToken,
  isValidLoyaltyWalletPassId,
} from "@/lib/loyalty/wallet-security";
import { loadLoyaltyWalletSyncData } from "@/lib/loyalty/wallet-sync-data";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const responseHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
};

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 5000,
  timeout: 10000,
};

type PassUpdateRouteContext = {
  params: Promise<{
    passTypeIdentifier: string;
    serialNumber: string;
  }>;
};

function respond(status: number): Response {
  return new Response(null, { status, headers: responseHeaders });
}

async function loadAuthenticatedPassContent(
  tx: Prisma.TransactionClient,
  input: Parameters<typeof authenticateLoyaltyAppleWalletPass>[1],
) {
  const pass = await authenticateLoyaltyAppleWalletPass(tx, input);

  if (!pass) {
    return null;
  }

  // The shared loader reconciles lifecycle state and redacts unavailable passes.
  const data = await loadLoyaltyWalletSyncData(tx, {
    passId: pass.id,
    now: new Date(),
  });

  if (
    !data ||
    data.pass.provider !== "APPLE" ||
    data.pass.authenticationTokenVersion !== pass.authenticationTokenVersion
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_UPDATE_CONTENT_UNAVAILABLE");
  }

  return {
    data,
    contentHash: hashLoyaltyWalletContent(data),
  };
}

export async function GET(
  request: Request,
  context: PassUpdateRouteContext,
): Promise<Response> {
  if (!isLoyaltyWalletProviderEnabled("APPLE")) {
    return respond(503);
  }

  try {
    const { passTypeIdentifier, serialNumber } = await context.params;
    const authorization = request.headers.get("authorization");
    const token = parseAppleWalletAuthorization(authorization);

    if (
      !token ||
      !isConfiguredAppleWalletPassType(passTypeIdentifier) ||
      !isValidLoyaltyWalletPassId(serialNumber)
    ) {
      return respond(401);
    }

    const input = { authorization, passTypeIdentifier, serialNumber };
    const prepared = await prisma.$transaction(
      (tx) => loadAuthenticatedPassContent(tx, input),
      transactionOptions,
    );

    if (!prepared) {
      return respond(401);
    }

    // Generate artwork and sign the pass after releasing database locks.
    const generated = await generateLoyaltyAppleWalletPass({
      data: prepared.data,
      authenticationTokenHash: hashAppleWalletAuthenticationToken(token),
    });

    const current = await prisma.$transaction(
      (tx) => loadAuthenticatedPassContent(tx, input),
      transactionOptions,
    );

    if (!current) {
      return respond(401);
    }

    // Eligibility and expiration can change without a revision increment.
    if (
      current.data.pass.revision !== prepared.data.pass.revision ||
      current.data.pass.authenticationTokenVersion !==
        prepared.data.pass.authenticationTokenVersion ||
      current.contentHash !== prepared.contentHash
    ) {
      return respond(503);
    }

    return new Response(new Uint8Array(generated.buffer), {
      status: 200,
      headers: {
        ...responseHeaders,
        "Content-Type": generated.mimeType,
        "Content-Disposition": 'attachment; filename="teff-rewards.pkpass"',
      },
    });
  } catch {
    console.warn("TEFF Rewards: Apple Wallet pass update failed.");
    return respond(503);
  }
}
