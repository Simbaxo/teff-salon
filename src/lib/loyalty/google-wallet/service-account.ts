import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { isLoyaltyWalletProviderEnabled } from "../wallet-config";

export type GoogleWalletServiceAccount = {
  email: string;
  keyId: string;
  privateKey: KeyObject;
};

function invalidCredentials() {
  return new Error("LOYALTY_GOOGLE_WALLET_INVALID_SERVICE_ACCOUNT");
}

export function loadLoyaltyGoogleWalletServiceAccount(): GoogleWalletServiceAccount | null {
  if (!isLoyaltyWalletProviderEnabled("GOOGLE")) {
    return null;
  }

  const encoded =
    process.env.TEFF_LOYALTY_GOOGLE_WALLET_SERVICE_ACCOUNT_BASE64?.trim();

  if (!encoded) {
    throw new Error("LOYALTY_GOOGLE_WALLET_SERVICE_ACCOUNT_MISSING");
  }

  try {
    const decoded = Buffer.from(encoded, "base64");

    if (decoded.toString("base64") !== encoded) {
      throw invalidCredentials();
    }

    const account: unknown = JSON.parse(decoded.toString("utf8"));

    if (!account || typeof account !== "object" || Array.isArray(account)) {
      throw invalidCredentials();
    }

    const {
      type,
      client_email: email,
      private_key_id: keyId,
      private_key: keyPem,
    } = account as Record<string, unknown>;

    if (
      type !== "service_account" ||
      typeof email !== "string" ||
      !/^[a-z0-9._-]+@[a-z0-9.-]+\.iam\.gserviceaccount\.com$/i.test(email) ||
      typeof keyId !== "string" ||
      !keyId.trim() ||
      typeof keyPem !== "string"
    ) {
      throw invalidCredentials();
    }

    const privateKey = createPrivateKey(keyPem);

    if (privateKey.asymmetricKeyType !== "rsa") {
      throw invalidCredentials();
    }

    return { email, keyId, privateKey };
  } catch {
    // Keep JSON parsing and cryptography errors from exposing key material.
    throw invalidCredentials();
  }
}

export function signLoyaltyGoogleWalletJwt(
  account: GoogleWalletServiceAccount,
  claims: Record<string, unknown>,
): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT", kid: account.keyId }),
  ).toString("base64url");

  const payload = Buffer.from(
    JSON.stringify({ ...claims, iss: account.email }),
  ).toString("base64url");

  const unsigned = `${header}.${payload}`;
  const signature = sign(
    "RSA-SHA256",
    Buffer.from(unsigned, "ascii"),
    account.privateKey,
  ).toString("base64url");

  return `${unsigned}.${signature}`;
}
