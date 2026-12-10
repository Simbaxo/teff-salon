import type { LoyaltyWalletSyncData } from "../wallet-sync-data";

import { buildLoyaltyWalletContent } from "../wallet-content";

import {
  deriveAppleWalletAuthenticationToken,
  isValidLoyaltyWalletPassId,
  verifyAppleWalletAuthenticationToken,
} from "../wallet-security";

import { getLoyaltyAppleWalletConfig } from "./config";

import { buildAppleWalletStoreCard } from "./content";

type AppleWalletMetadataInput = {
  data: LoyaltyWalletSyncData;
  authenticationTokenHash: string | null;
};

// Build the unsigned Apple pass metadata.
// Never expose this object through an ordinary JSON endpoint.
export function buildAppleWalletPassMetadata(input: AppleWalletMetadataInput) {
  const { data, authenticationTokenHash } = input;

  const config = getLoyaltyAppleWalletConfig();

  if (!config) {
    throw new Error("LOYALTY_APPLE_WALLET_DISABLED");
  }

  if (data.pass.provider !== "APPLE") {
    throw new Error("LOYALTY_APPLE_WALLET_PROVIDER_MISMATCH");
  }

  if (!isValidLoyaltyWalletPassId(data.pass.id)) {
    throw new Error("LOYALTY_WALLET_INVALID_PASS_ID");
  }

  const authenticationToken = deriveAppleWalletAuthenticationToken(
    data.pass.id,
    data.pass.authenticationTokenVersion,
  );

  // Confirm that the derived credential matches
  // the original persisted authentication hash.
  if (
    !verifyAppleWalletAuthenticationToken(
      authenticationToken,
      authenticationTokenHash,
    )
  ) {
    throw new Error("LOYALTY_APPLE_WALLET_TOKEN_CONFIGURATION_MISMATCH");
  }

  const content = buildLoyaltyWalletContent(data);

  const permanentlyRevoked = data.pass.status === "REVOKED";

  const available =
    content.availability === "AVAILABLE" && data.pass.status === "ACTIVE";

  if (content.availability === "AVAILABLE" && !available) {
    throw new Error("LOYALTY_APPLE_WALLET_INCONSISTENT_PASS_STATE");
  }

  // The barcode is an identifier, not authorization.
  // The future lookup endpoint must independently authorize access.
  const barcodeUrl = new URL(
    `/rewards/card/${data.pass.id}`,
    config.websiteUrl,
  ).toString();

  const metadata = {
    formatVersion: 1 as const,

    passTypeIdentifier: config.passTypeIdentifier,
    teamIdentifier: config.teamIdentifier,

    serialNumber: data.pass.id,

    organizationName: config.organizationName,
    description: config.description,

    logoText: "TEFF Rewards",

    backgroundColor: config.colors.background,
    foregroundColor: config.colors.foreground,
    labelColor: config.colors.label,

    suppressStripShine: true,

    // Preserve update credentials even after revocation
    // so existing devices can retrieve redacted content.
    webServiceURL: `${config.webServiceUrl.replace(/\/+$/, "")}/`,
    authenticationToken,

    // Permanent revocation must never be reversible.
    voided: permanentlyRevoked,

    sharingProhibited: true,

    // Unavailable cards must not display membership barcodes.
    barcodes: available
      ? [
          {
            format: "PKBarcodeFormatQR" as const,
            message: barcodeUrl,
            messageEncoding: "iso-8859-1",
            altText: "TEFF Rewards",
          },
        ]
      : [],

    storeCard: buildAppleWalletStoreCard(content),
  };

  return metadata;
}

export type LoyaltyAppleWalletPassMetadata = ReturnType<
  typeof buildAppleWalletPassMetadata
>;
