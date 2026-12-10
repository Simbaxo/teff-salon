import { createHmac, timingSafeEqual } from "node:crypto";

import { normalizeLoyaltyPhone } from "./identity-lock";

const IDENTITY_NAMESPACE = "teff-rewards:wallet-identity:v1";

const MAX_DATABASE_INTEGER = 2_147_483_647;

const FINGERPRINT_PATTERN = /^[a-f0-9]{64}$/;

type WalletIdentityInput = {
  memberId: number;
  customerId: number;
  verifiedPhone: string;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function getWalletIdentitySecret(): Buffer {
  const secret = process.env.TEFF_LOYALTY_WALLET_IDENTITY_SECRET;

  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
    throw new Error("LOYALTY_WALLET_IDENTITY_SECRET_NOT_CONFIGURED");
  }

  return Buffer.from(secret, "hex");
}

// Bind a Wallet pass to a verified membership identity.
// Do not include mutable profile or session information.
export function createLoyaltyWalletIdentityFingerprint(
  input: WalletIdentityInput,
): string {
  const { memberId, customerId, verifiedPhone } = input;

  if (!isValidId(memberId) || !isValidId(customerId)) {
    throw new Error("LOYALTY_WALLET_INVALID_IDENTITY");
  }

  const normalizedPhone = normalizeLoyaltyPhone(verifiedPhone);

  if (!normalizedPhone || normalizedPhone !== verifiedPhone) {
    throw new Error("LOYALTY_WALLET_INVALID_VERIFIED_PHONE");
  }

  const identity = [
    IDENTITY_NAMESPACE,
    memberId,
    customerId,
    normalizedPhone,
  ].join(":");

  return createHmac("sha256", getWalletIdentitySecret())
    .update(identity)
    .digest("hex");
}

// Compare fingerprints without exposing the original identity.
export function matchesLoyaltyWalletIdentityFingerprint(
  storedFingerprint: unknown,
  currentFingerprint: unknown,
): boolean {
  if (
    typeof storedFingerprint !== "string" ||
    typeof currentFingerprint !== "string" ||
    !FINGERPRINT_PATTERN.test(storedFingerprint) ||
    !FINGERPRINT_PATTERN.test(currentFingerprint)
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(storedFingerprint, "hex"),
    Buffer.from(currentFingerprint, "hex"),
  );
}
