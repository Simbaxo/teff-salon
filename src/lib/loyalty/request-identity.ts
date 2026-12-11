import { createHmac } from "node:crypto";
import { isIP } from "node:net";

// Normalize equivalent IPv6 representations and
// treat IPv4-mapped IPv6 addresses as IPv4.
function normalizeRequestIp(ip: string): string {
  const version = isIP(ip);

  if (version === 4) {
    return ip;
  }

  if (version !== 6 || ip.includes("%")) {
    throw new Error("LOYALTY_INVALID_REQUEST_IP");
  }

  const normalized = new URL(`http://[${ip}]/`).hostname.slice(1, -1);

  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(normalized);

  if (mapped) {
    const high = Number.parseInt(mapped[1], 16);
    const low = Number.parseInt(mapped[2], 16);

    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }

  return normalized;
}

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

    ip = normalizeRequestIp(forwardedIp);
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

export function isAllowedLoyaltyWalletIssuanceOrigin(
  request: Request,
): boolean {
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
