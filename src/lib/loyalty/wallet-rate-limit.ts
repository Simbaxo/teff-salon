import { createHmac } from "node:crypto";
import type { Prisma, LoyaltyWalletProvider } from "@/generated/prisma/client";
import { isValidLoyaltyWalletPassId } from "./wallet-security";

export const LOYALTY_WALLET_RATE_LIMITS = {
  memberShort: {
    maximum: 5,
    windowSeconds: 600,
  },

  memberDaily: {
    maximum: 20,
    windowSeconds: 86_400,
  },

  ipHourly: {
    maximum: 30,
    windowSeconds: 3600,
  },

  appleWebServiceIpMinute: {
    maximum: 180,
    windowSeconds: 60,
  },

  appleWebServicePassMinute: {
    maximum: 12,
    windowSeconds: 60,
  },
} as const;

type RateLimitScope = keyof typeof LOYALTY_WALLET_RATE_LIMITS;

type RateLimitInput = {
  provider: LoyaltyWalletProvider;
  scope: RateLimitScope;
  identity: string;
};

export type LoyaltyWalletRateLimitResult =
  | {
      allowed: true;
      remaining: number;
      expiresAt: Date;
    }
  | {
      allowed: false;
      retryAfterSeconds: number;
      expiresAt: Date;
    };

// Keep rate-limit identities separate from other
// Rewards authentication and identity hashes.
function createRateLimitKey(input: RateLimitInput): string {
  const { provider, scope, identity } = input;

  if (provider !== "APPLE" && provider !== "GOOGLE") {
    throw new Error("LOYALTY_WALLET_INVALID_PROVIDER");
  }

  if (!Object.hasOwn(LOYALTY_WALLET_RATE_LIMITS, scope)) {
    throw new Error("LOYALTY_WALLET_INVALID_RATE_LIMIT_SCOPE");
  }

  if (scope === "ipHourly" || scope === "appleWebServiceIpMinute") {
    if (!/^[a-f0-9]{64}$/.test(identity)) {
      throw new Error("LOYALTY_WALLET_INVALID_REQUEST_IDENTITY");
    }
  } else if (scope === "appleWebServicePassMinute") {
    if (!isValidLoyaltyWalletPassId(identity)) {
      throw new Error("LOYALTY_WALLET_INVALID_PASS_ID");
    }
  } else {
    const memberId = Number(identity);

    if (
      !Number.isSafeInteger(memberId) ||
      memberId < 1 ||
      memberId > 2_147_483_647 ||
      String(memberId) !== identity
    ) {
      throw new Error("LOYALTY_WALLET_INVALID_MEMBER_ID");
    }
  }

  const secret = process.env.TEFF_LOYALTY_AUTH_SECRET;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("LOYALTY_AUTH_SECRET_NOT_CONFIGURED");
  }

  return createHmac("sha256", secret)
    .update(`teff-wallet-rate-limit:v1:${provider}:${scope}:${identity}`)
    .digest("hex");
}

// Must run inside a ReadCommitted transaction.
// The advisory lock serializes requests for this counter.
async function consumeRateLimit(
  tx: Prisma.TransactionClient,
  input: RateLimitInput,
): Promise<LoyaltyWalletRateLimitResult> {
  const key = createRateLimitKey(input);

  const policy = LOYALTY_WALLET_RATE_LIMITS[input.scope];

  await tx.$queryRaw`
    SELECT pg_advisory_xact_lock(
      hashtext('teff-wallet-rate-limit'),
      hashtext(${key})
    )::text
  `;

  // Protect existing counters from concurrent cleanup.
  // The advisory lock also protects counters not yet created.
  const counters = await tx.$queryRaw<
    {
      count: number;
      expiresAt: Date;
    }[]
  >`
    SELECT "count", "expiresAt"
    FROM "LoyaltyWalletRateLimit"
    WHERE "key" = ${key}
    FOR UPDATE
  `;

  const existing = counters[0] ?? null;

  // Read absolute database time after acquiring both locks.
  // Epoch milliseconds avoid timezone conversion ambiguity.
  const timestamps = await tx.$queryRaw<{ nowMs: number }[]>`
    SELECT (
      EXTRACT(EPOCH FROM clock_timestamp()) * 1000
    )::double precision AS "nowMs"
  `;

  const nowMs = timestamps[0]?.nowMs;

  if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
    throw new Error("LOYALTY_WALLET_INVALID_RATE_LIMIT_TIME");
  }

  const now = new Date(Math.floor(nowMs));

  // Start a new fixed window when no counter exists
  // or the previous window has expired.
  if (!existing || existing.expiresAt <= now) {
    const expiresAt = new Date(now.getTime() + policy.windowSeconds * 1000);

    await tx.loyaltyWalletRateLimit.upsert({
      where: { key },

      create: {
        key,
        count: 1,
        windowStartedAt: now,
        expiresAt,
      },

      update: {
        count: 1,
        windowStartedAt: now,
        expiresAt,
      },
    });

    return {
      allowed: true,
      remaining: policy.maximum - 1,
      expiresAt,
    };
  }

  if (existing.count >= policy.maximum) {
    return {
      allowed: false,

      retryAfterSeconds: Math.max(
        1,
        Math.ceil((existing.expiresAt.getTime() - now.getTime()) / 1000),
      ),

      expiresAt: existing.expiresAt,
    };
  }

  const updated = await tx.loyaltyWalletRateLimit.update({
    where: { key },

    data: {
      count: {
        increment: 1,
      },
    },
  });

  return {
    allowed: true,
    remaining: policy.maximum - updated.count,
    expiresAt: updated.expiresAt,
  };
}

// Apply the IP limit before membership authentication.
export async function consumeLoyaltyWalletIpRateLimit(
  tx: Prisma.TransactionClient,
  input: {
    provider: LoyaltyWalletProvider;
    requestIpHash: string;
  },
) {
  return consumeRateLimit(tx, {
    provider: input.provider,
    scope: "ipHourly",
    identity: input.requestIpHash,
  });
}

// The caller must authenticate the membership first.
// Always acquire member counters in the same order.
export async function consumeLoyaltyWalletMemberRateLimit(
  tx: Prisma.TransactionClient,
  input: {
    provider: LoyaltyWalletProvider;
    memberId: number;
  },
): Promise<LoyaltyWalletRateLimitResult> {
  const identity = String(input.memberId);

  const short = await consumeRateLimit(tx, {
    provider: input.provider,
    scope: "memberShort",
    identity,
  });

  if (!short.allowed) {
    return short;
  }

  const daily = await consumeRateLimit(tx, {
    provider: input.provider,
    scope: "memberDaily",
    identity,
  });

  if (!daily.allowed) {
    return daily;
  }

  return {
    allowed: true,
    remaining: Math.min(short.remaining, daily.remaining),

    expiresAt: new Date(
      Math.min(short.expiresAt.getTime(), daily.expiresAt.getTime()),
    ),
  };
}

export async function consumeAppleWalletWebServiceIpRateLimit(
  tx: Prisma.TransactionClient,
  requestIpHash: string,
): Promise<LoyaltyWalletRateLimitResult> {
  return consumeRateLimit(tx, {
    provider: "APPLE",
    scope: "appleWebServiceIpMinute",
    identity: requestIpHash,
  });
}

// Call only after authenticating the installed pass.
export async function consumeAppleWalletWebServicePassRateLimit(
  tx: Prisma.TransactionClient,
  passId: string,
): Promise<LoyaltyWalletRateLimitResult> {
  return consumeRateLimit(tx, {
    provider: "APPLE",
    scope: "appleWebServicePassMinute",
    identity: passId,
  });
}
