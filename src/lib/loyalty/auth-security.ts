import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

import { LOYALTY_AUTH_LIMITS } from "./constants";

function getVerificationSecret(): string {
  const secret = process.env.TEFF_LOYALTY_AUTH_SECRET;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("LOYALTY_AUTH_SECRET_NOT_CONFIGURED");
  }

  return secret;
}

// Generate a cryptographically secure numeric
// verification code, including leading zeros.

export function generateLoyaltyVerificationCode(): string {
  const length = LOYALTY_AUTH_LIMITS.otpLength;

  return randomInt(0, 10 ** length)
    .toString()
    .padStart(length, "0");
}

export function isValidLoyaltyVerificationCode(code: unknown): code is string {
  return (
    typeof code === "string" &&
    code.length === LOYALTY_AUTH_LIMITS.otpLength &&
    /^\d+$/.test(code)
  );
}

// Bind the code to its specific verification
// challenge and normalized phone identity.
//
// Never store the original verification code.

export function hashLoyaltyVerificationCode(
  challengeId: string,
  phone: string,
  code: string,
): string {
  if (
    !challengeId ||
    !/^\+[1-9]\d{7,14}$/.test(phone) ||
    !isValidLoyaltyVerificationCode(code)
  ) {
    throw new Error("LOYALTY_INVALID_VERIFICATION_INPUT");
  }

  return createHmac("sha256", getVerificationSecret())
    .update(JSON.stringify(["teff-loyalty-otp-v1", challengeId, phone, code]))
    .digest("hex");
}

// Compare hashes without leaking information
// through ordinary string comparison timing.

export function matchesLoyaltyVerificationCode(
  challengeId: string,
  phone: string,
  code: unknown,
  storedHash: string,
): boolean {
  if (
    !isValidLoyaltyVerificationCode(code) ||
    !/^[a-f0-9]{64}$/.test(storedHash)
  ) {
    return false;
  }

  const calculatedHash = hashLoyaltyVerificationCode(challengeId, phone, code);

  return timingSafeEqual(
    Buffer.from(calculatedHash, "hex"),
    Buffer.from(storedHash, "hex"),
  );
}

// Generate an opaque customer session token.
// This is independent of the staff Auth.js session.

export function generateLoyaltySessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashLoyaltySessionToken(token: string): string {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new Error("LOYALTY_INVALID_SESSION_TOKEN");
  }

  return createHash("sha256")
    .update("teff-loyalty-session-v1:")
    .update(token)
    .digest("hex");
}

export function getLoyaltyVerificationExpiration(now: Date): Date {
  if (!Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_AUTH_TIMESTAMP");
  }

  return new Date(
    now.getTime() + LOYALTY_AUTH_LIMITS.otpValidityMinutes * 60_000,
  );
}

export function getLoyaltySessionExpiration(now: Date): Date {
  if (!Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_AUTH_TIMESTAMP");
  }

  return new Date(
    now.getTime() + LOYALTY_AUTH_LIMITS.sessionValidityDays * 86_400_000,
  );
}
