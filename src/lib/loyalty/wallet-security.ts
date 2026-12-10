import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

const APPLE_TOKEN_NAMESPACE = "teff-rewards:apple-wallet:v1";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function getAppleWalletTokenSecret(): Buffer {
  const secret = process.env.TEFF_LOYALTY_APPLE_WALLET_TOKEN_SECRET;

  // Require a dedicated 256-bit secret encoded as hexadecimal.
  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
    throw new Error("LOYALTY_WALLET_TOKEN_SECRET_NOT_CONFIGURED");
  }

  return Buffer.from(secret, "hex");
}

export function isValidLoyaltyWalletPassId(passId: unknown): passId is string {
  return typeof passId === "string" && UUID_PATTERN.test(passId);
}

// Generate an opaque identifier independent of customer information.
export function generateLoyaltyWalletPassId(): string {
  return randomUUID();
}

// Reproduce the same Apple token for the lifetime of a pass version.
export function deriveAppleWalletAuthenticationToken(
  passId: string,
  version: number,
): string {
  if (!isValidLoyaltyWalletPassId(passId)) {
    throw new Error("LOYALTY_WALLET_INVALID_PASS_ID");
  }

  if (
    !Number.isSafeInteger(version) ||
    version < 1 ||
    version > 2_147_483_647
  ) {
    throw new Error("LOYALTY_WALLET_INVALID_TOKEN_VERSION");
  }

  return createHmac("sha256", getAppleWalletTokenSecret())
    .update(`${APPLE_TOKEN_NAMESPACE}:${passId}:${version}`)
    .digest("base64url");
}

// Persist only the hash, never the raw authentication token.
export function hashAppleWalletAuthenticationToken(token: string): string {
  if (!TOKEN_PATTERN.test(token)) {
    throw new Error("LOYALTY_WALLET_INVALID_AUTH_TOKEN");
  }

  return createHash("sha256").update(token).digest("hex");
}

// Compare authentication hashes without timing-sensitive equality.
export function verifyAppleWalletAuthenticationToken(
  token: unknown,
  storedHash: string | null,
): boolean {
  if (
    typeof token !== "string" ||
    !TOKEN_PATTERN.test(token) ||
    typeof storedHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(storedHash)
  ) {
    return false;
  }

  const submittedHash = hashAppleWalletAuthenticationToken(token);

  return timingSafeEqual(
    Buffer.from(submittedHash, "hex"),
    Buffer.from(storedHash, "hex"),
  );
}
