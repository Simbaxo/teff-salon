import { createHmac } from "node:crypto";
import { isIP } from "node:net";

// Use only the deployment platform's trusted IP header.
// Local development uses a consistent loopback identity.
export function getLoyaltyRequestIpHash(request: Request): string {
  let ip: string;

  if (process.env.NODE_ENV === "production") {
    if (process.env.VERCEL !== "1") {
      throw new Error("LOYALTY_UNTRUSTED_REQUEST_PLATFORM");
    }

    const forwardedIp = request.headers.get("x-vercel-forwarded-for")?.trim();

    if (!forwardedIp || isIP(forwardedIp) === 0) {
      throw new Error("LOYALTY_REQUEST_IP_UNAVAILABLE");
    }

    ip = forwardedIp;
  } else {
    ip = "127.0.0.1";
  }

  const secret = process.env.TEFF_LOYALTY_AUTH_SECRET;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("LOYALTY_AUTH_SECRET_NOT_CONFIGURED");
  }

  // Separate IP hashing from OTP hashing.
  return createHmac("sha256", secret)
    .update(`teff-loyalty-request-ip-v1:${ip}`)
    .digest("hex");
}
