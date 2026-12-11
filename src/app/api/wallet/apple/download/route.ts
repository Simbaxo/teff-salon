import { cookies } from "next/headers";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { LOYALTY_SESSION_COOKIE_NAME } from "@/lib/loyalty/constants";
import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";
import { getLoyaltyRequestIpHash } from "@/lib/loyalty/request-identity";
import { loadLoyaltyCustomerSession } from "@/lib/loyalty/session-service";
import {
  consumeLoyaltyWalletIpRateLimit,
  consumeLoyaltyWalletMemberRateLimit,
} from "@/lib/loyalty/wallet-rate-limit";
import { isLoyaltyWalletProviderEnabled } from "@/lib/loyalty/wallet-config";
import {
  prepareLoyaltyAppleWalletIssuance,
  verifyLoyaltyAppleWalletIssuance,
} from "@/lib/loyalty/apple-wallet/issuance";
import { generateLoyaltyAppleWalletPass } from "@/lib/loyalty/apple-wallet/pass-generator";
import { loadLoyaltyAppleWalletCertificates } from "@/lib/loyalty/apple-wallet/certificates";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
};

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 5000,
  timeout: 10000,
};

// Rate-limit counters must observe committed changes
// after acquiring their PostgreSQL advisory locks.
const rateLimitTransactionOptions = {
  ...transactionOptions,
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
};

function reject(code: string, message: string, status: number) {
  return Response.json(
    {
      success: false,
      code,
      message,
    },
    {
      status,
      headers,
    },
  );
}

function rateLimited(retryAfterSeconds: number) {
  return Response.json(
    {
      success: false,
      code: "WALLET_RATE_LIMITED",
      message: "Has realizado demasiadas solicitudes. Inténtalo más tarde.",
      retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        ...headers,
        "Retry-After": String(retryAfterSeconds),
      },
    },
  );
}

// Protect state-changing issuance against cross-origin requests.
// Do not trust forwarded host headers supplied by the browser.
function isAllowedRequestOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");

  if (!origin) {
    return false;
  }

  if (process.env.NODE_ENV === "production") {
    return origin === "https://teffbeauty.com";
  }

  try {
    const url = new URL(origin);

    return (
      url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
      origin === new URL(request.url).origin
    );
  } catch {
    return false;
  }
}

async function issueAppleWalletPass(request: Request) {
  // Disabled integrations must not access the database.
  if (!isLoyaltyAuthEnabled() || !isLoyaltyWalletProviderEnabled("APPLE")) {
    return reject(
      "WALLET_UNAVAILABLE",
      "Apple Wallet no está disponible actualmente.",
      503,
    );
  }

  if (!isAllowedRequestOrigin(request)) {
    return reject("INVALID_ORIGIN", "Solicitud no autorizada.", 403);
  }

  const cookieStore = await cookies();

  const token = cookieStore.get(LOYALTY_SESSION_COOKIE_NAME)?.value;

  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return reject(
      "AUTHENTICATION_REQUIRED",
      "Inicia sesión en TEFF Rewards.",
      401,
    );
  }
  try {
    const requestIpHash = getLoyaltyRequestIpHash(request);

    // Commit the IP allowance independently of issuance.
    const ipLimit = await prisma.$transaction(
      (tx) =>
        consumeLoyaltyWalletIpRateLimit(tx, {
          provider: "APPLE",
          requestIpHash,
        }),
      rateLimitTransactionOptions,
    );

    if (!ipLimit.allowed) {
      return rateLimited(ipLimit.retryAfterSeconds);
    }

    // Authenticate before consuming a member's allowance.
    const memberLimit = await prisma.$transaction(async (tx) => {
      const session = await loadLoyaltyCustomerSession(tx, token, new Date());

      if (!session) {
        return null;
      }

      return consumeLoyaltyWalletMemberRateLimit(tx, {
        provider: "APPLE",
        memberId: session.member.id,
      });
    }, rateLimitTransactionOptions);

    if (!memberLimit) {
      return reject(
        "AUTHENTICATION_REQUIRED",
        "Inicia sesión en TEFF Rewards.",
        401,
      );
    }

    if (!memberLimit.allowed) {
      return rateLimited(memberLimit.retryAfterSeconds);
    }

    // Validate signing configuration before creating
    // or replacing any persistent Wallet pass.
    const credentials = loadLoyaltyAppleWalletCertificates(new Date());

    if (!credentials) {
      return reject(
        "WALLET_UNAVAILABLE",
        "Apple Wallet no está disponible actualmente.",
        503,
      );
    }

    // Transaction 1: authenticate and prepare the pass.
    const prepared = await prisma.$transaction(
      (tx) =>
        prepareLoyaltyAppleWalletIssuance(tx, {
          token,
          now: new Date(),
        }),
      transactionOptions,
    );

    if (!prepared) {
      return reject(
        "PASS_NOT_AVAILABLE",
        "No podemos generar tu tarjeta en este momento.",
        403,
      );
    }

    // Generate the signed bundle outside database locks.
    const generated = await generateLoyaltyAppleWalletPass({
      data: prepared.data,

      authenticationTokenHash: prepared.authenticationTokenHash,

      now: new Date(),
    });

    // Transaction 2: revalidate authorization and content.
    const stillValid = await prisma.$transaction(
      (tx) =>
        verifyLoyaltyAppleWalletIssuance(tx, {
          token,
          prepared,
          now: new Date(),
        }),
      transactionOptions,
    );

    if (!stillValid) {
      return reject(
        "PASS_STATE_CHANGED",
        "Tu tarjeta cambió. Actualiza e inténtalo nuevamente.",
        409,
      );
    }

    // Never expose unsigned metadata or credentials as JSON.
    return new Response(new Uint8Array(generated.buffer), {
      status: 200,

      headers: {
        ...headers,

        "Content-Type": generated.mimeType,

        "Content-Disposition": 'attachment; filename="teff-rewards.pkpass"',
      },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      return reject(
        "PASS_STATE_CHANGED",
        "Tu tarjeta cambió. Inténtalo nuevamente.",
        409,
      );
    }

    // Never log customer details, session tokens,
    // signing credentials or generated pass contents.
    console.warn("TEFF Rewards: Apple Wallet issuance failed.");

    return reject(
      "WALLET_ISSUANCE_FAILED",
      "No fue posible generar tu tarjeta. Inténtalo más tarde.",
      503,
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  const response = await issueAppleWalletPass(request);

  // Return browser form failures to Rewards. API callers receive JSON errors.
  const acceptsHtml = request.headers
    .get("accept")
    ?.split(",")
    .some((entry) => entry.split(";")[0]?.trim() === "text/html");

  if (response.ok || !acceptsHtml || !isAllowedRequestOrigin(request)) {
    return response;
  }

  const status =
    response.status === 401
      ? "sign-in"
      : response.status === 429
        ? "rate-limited"
        : "download-error";

  return new Response(null, {
    status: 303,
    headers: {
      ...headers,
      Location: `/rewards?wallet=${status}`,
    },
  });
}
