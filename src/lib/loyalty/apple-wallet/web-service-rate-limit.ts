import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getLoyaltyRequestIpHash } from "../request-identity";
import { consumeAppleWalletWebServiceIpRateLimit } from "../wallet-rate-limit";

export function appleWalletRateLimitedResponse(retryAfterSeconds: number) {
  return new Response(null, {
    status: 429,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Retry-After": String(retryAfterSeconds),
    },
  });
}

export async function limitAppleWalletWebServiceRequest(
  request: Request,
): Promise<Response | null> {
  const requestIpHash = getLoyaltyRequestIpHash(request);

  const result = await prisma.$transaction(
    (tx) => consumeAppleWalletWebServiceIpRateLimit(tx, requestIpHash),
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5000,
      timeout: 10000,
    },
  );

  return result.allowed
    ? null
    : appleWalletRateLimitedResponse(result.retryAfterSeconds);
}
