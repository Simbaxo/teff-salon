import { cookies } from "next/headers";
import { Prisma } from "@/generated/prisma/client";
import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";
import { LOYALTY_SESSION_COOKIE_NAME } from "@/lib/loyalty/constants";
import { getLoyaltyGoogleWalletConfig } from "@/lib/loyalty/google-wallet/config";
import { prepareLoyaltyGoogleWalletIssuance } from "@/lib/loyalty/google-wallet/issuance";
import { buildLoyaltyGoogleWalletSaveUrl } from "@/lib/loyalty/google-wallet/save-url";
import { loadLoyaltyGoogleWalletServiceAccount } from "@/lib/loyalty/google-wallet/service-account";
import {
  getLoyaltyRequestIpHash,
  isAllowedLoyaltyWalletIssuanceOrigin,
} from "@/lib/loyalty/request-identity";
import { loadLoyaltyCustomerSession } from "@/lib/loyalty/session-service";
import {
  isLoyaltyWalletProviderEnabled,
  isLoyaltyWalletSyncEnabled,
} from "@/lib/loyalty/wallet-config";
import {
  consumeLoyaltyWalletIpRateLimit,
  consumeLoyaltyWalletMemberRateLimit,
} from "@/lib/loyalty/wallet-rate-limit";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
};

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 5000,
  timeout: 10000,
};

function respond(status: number, code: string, retryAfterSeconds?: number) {
  return Response.json(
    { code },
    {
      status,
      headers:
        retryAfterSeconds === undefined
          ? headers
          : { ...headers, "Retry-After": String(retryAfterSeconds) },
    },
  );
}

export async function POST(request: Request): Promise<Response> {
  if (
    !isLoyaltyAuthEnabled() ||
    !isLoyaltyWalletProviderEnabled("GOOGLE") ||
    !isLoyaltyWalletSyncEnabled()
  ) {
    return respond(503, "WALLET_UNAVAILABLE");
  }

  if (!isAllowedLoyaltyWalletIssuanceOrigin(request)) {
    return respond(403, "INVALID_ORIGIN");
  }

  try {
    const token = (await cookies()).get(LOYALTY_SESSION_COOKIE_NAME)?.value;

    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return respond(401, "AUTHENTICATION_REQUIRED");
    }

    const requestIpHash = getLoyaltyRequestIpHash(request);
    const ipLimit = await prisma.$transaction(
      (tx) =>
        consumeLoyaltyWalletIpRateLimit(tx, {
          provider: "GOOGLE",
          requestIpHash,
        }),
      transactionOptions,
    );

    if (!ipLimit.allowed) {
      return respond(429, "WALLET_RATE_LIMITED", ipLimit.retryAfterSeconds);
    }

    const config = getLoyaltyGoogleWalletConfig();
    const account = loadLoyaltyGoogleWalletServiceAccount();

    if (!config || !account) {
      return respond(503, "WALLET_UNAVAILABLE");
    }

    const result = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const session = await loadLoyaltyCustomerSession(tx, token, now);

      if (!session) {
        return { status: "UNAUTHORIZED" as const };
      }

      const limit = await consumeLoyaltyWalletMemberRateLimit(tx, {
        provider: "GOOGLE",
        memberId: session.member.id,
      });

      if (!limit.allowed) {
        return {
          status: "RATE_LIMITED" as const,
          retryAfterSeconds: limit.retryAfterSeconds,
        };
      }

      return prepareLoyaltyGoogleWalletIssuance(tx, { config, token, now });
    }, transactionOptions);

    switch (result.status) {
      case "UNAUTHORIZED":
        return respond(401, "AUTHENTICATION_REQUIRED");
      case "RATE_LIMITED":
        return respond(429, "WALLET_RATE_LIMITED", result.retryAfterSeconds);
      case "UNAVAILABLE":
        return respond(503, "WALLET_UNAVAILABLE");
      case "PENDING":
        return respond(202, "WALLET_PENDING", 120);
      case "READY":
        return Response.json(
          {
            code: "WALLET_READY",
            saveUrl: buildLoyaltyGoogleWalletSaveUrl(
              config,
              account,
              result.passId,
            ),
          },
          { headers },
        );
    }
  } catch {
    console.warn("TEFF Rewards: Google Wallet issuance failed.");
    return respond(503, "WALLET_UNAVAILABLE");
  }
}
