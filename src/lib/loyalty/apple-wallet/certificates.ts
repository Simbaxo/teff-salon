import { X509Certificate, createPrivateKey } from "node:crypto";

import { getLoyaltyAppleWalletConfig } from "./config";

const MAX_CERTIFICATE_BYTES = 32_768;
const MAX_PRIVATE_KEY_BYTES = 65_536;

function requireBase64Pem(key: string, maximumBytes: number): Buffer {
  const value = process.env[key]?.trim();

  if (!value) {
    throw new Error("LOYALTY_APPLE_WALLET_CERTIFICATE_CONFIGURATION_MISSING");
  }

  if (
    value.length > Math.ceil(maximumBytes / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value) ||
    value.length % 4 !== 0
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_CERTIFICATE_ENCODING");
  }

  const decoded = Buffer.from(value, "base64");

  if (
    decoded.length === 0 ||
    decoded.length > maximumBytes ||
    decoded.toString("base64") !== value
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_CERTIFICATE_ENCODING");
  }

  return decoded;
}

function assertCertificateValidity(
  certificate: X509Certificate,
  now: Date,
): void {
  const validFrom = Date.parse(certificate.validFrom);
  const validTo = Date.parse(certificate.validTo);

  if (
    !Number.isFinite(validFrom) ||
    !Number.isFinite(validTo) ||
    validFrom > now.getTime() ||
    validTo <= now.getTime()
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_CERTIFICATE_EXPIRED_OR_NOT_VALID");
  }
}

// Load signing credentials only when Apple Wallet is enabled.
// Never return this configuration through a public API.
export function loadLoyaltyAppleWalletCertificates(now: Date = new Date()) {
  const config = getLoyaltyAppleWalletConfig();

  if (!config) {
    return null;
  }

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_TIMESTAMP");
  }

  const signerCert = requireBase64Pem(
    "TEFF_LOYALTY_APPLE_SIGNER_CERT_BASE64",
    MAX_CERTIFICATE_BYTES,
  );

  const signerKey = requireBase64Pem(
    "TEFF_LOYALTY_APPLE_SIGNER_KEY_BASE64",
    MAX_PRIVATE_KEY_BYTES,
  );

  const wwdr = requireBase64Pem(
    "TEFF_LOYALTY_APPLE_WWDR_CERT_BASE64",
    MAX_CERTIFICATE_BYTES,
  );

  const signerKeyPassphrase =
    process.env.TEFF_LOYALTY_APPLE_SIGNER_KEY_PASSPHRASE || undefined;

  let signingCertificate: X509Certificate;
  let intermediateCertificate: X509Certificate;

  try {
    signingCertificate = new X509Certificate(signerCert);
    intermediateCertificate = new X509Certificate(wwdr);
  } catch {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_CERTIFICATE");
  }

  assertCertificateValidity(signingCertificate, now);
  assertCertificateValidity(intermediateCertificate, now);

  // The signer must be a leaf certificate issued
  // by the configured intermediate certificate.
  if (
    signingCertificate.ca ||
    !intermediateCertificate.ca ||
    !signingCertificate.checkIssued(intermediateCertificate) ||
    !signingCertificate.verify(intermediateCertificate.publicKey)
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_CERTIFICATE_CHAIN");
  }

  // Verify the registered Pass Type ID and Team ID.
  const subjectFields = signingCertificate.subject.split("\n");

  if (
    !subjectFields.includes(`UID=${config.passTypeIdentifier}`) ||
    !subjectFields.includes(`OU=${config.teamIdentifier}`)
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_CERTIFICATE_IDENTITY_MISMATCH");
  }

  try {
    const privateKey = createPrivateKey({
      key: signerKey,
      format: "pem",
      passphrase: signerKeyPassphrase,
    });

    if (!signingCertificate.checkPrivateKey(privateKey)) {
      throw new Error("PRIVATE_KEY_MISMATCH");
    }
  } catch {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_SIGNING_KEY");
  }

  return {
    certificates: {
      signerCert,
      signerKey,
      wwdr,

      ...(signerKeyPassphrase !== undefined ? { signerKeyPassphrase } : {}),
    },

    metadata: {
      signerExpiresAt: new Date(signingCertificate.validTo),

      intermediateExpiresAt: new Date(intermediateCertificate.validTo),
    },
  };
}

export type LoyaltyAppleWalletCertificates = NonNullable<
  ReturnType<typeof loadLoyaltyAppleWalletCertificates>
>;
