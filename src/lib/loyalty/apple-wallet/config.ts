import { isLoyaltyWalletProviderEnabled } from "../wallet-config";

export const TEFF_APPLE_WALLET = {
  organizationName: "TEFF Beauty Salon",
  description: "TEFF Rewards",
  passStyle: "storeCard",

  websiteUrl: "https://teffbeauty.com",

  webServiceUrl: "https://teffbeauty.com/api/wallet/apple",

  colors: {
    background: "rgb(37, 79, 59)",
    foreground: "rgb(255, 255, 255)",
    label: "rgb(232, 211, 160)",
  },

  mimeType: "application/vnd.apple.pkpass",
} as const;

function requireEnvironmentVariable(key: string): string {
  const value = process.env[key]?.trim();

  if (!value) {
    throw new Error("LOYALTY_APPLE_WALLET_CONFIGURATION_MISSING");
  }

  return value;
}

// Resolve Apple configuration only when explicitly enabled.
// Never expose certificate material to browser code.
export function getLoyaltyAppleWalletConfig() {
  if (!isLoyaltyWalletProviderEnabled("APPLE")) {
    return null;
  }

  const passTypeIdentifier = requireEnvironmentVariable(
    "TEFF_LOYALTY_APPLE_PASS_TYPE_IDENTIFIER",
  );

  const teamIdentifier = requireEnvironmentVariable(
    "TEFF_LOYALTY_APPLE_TEAM_IDENTIFIER",
  );

  if (!/^pass\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(passTypeIdentifier)) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_PASS_TYPE_IDENTIFIER");
  }

  if (!/^[A-Z0-9]{10}$/.test(teamIdentifier)) {
    throw new Error("LOYALTY_APPLE_WALLET_INVALID_TEAM_IDENTIFIER");
  }

  return {
    ...TEFF_APPLE_WALLET,
    passTypeIdentifier,
    teamIdentifier,
  };
}

export type LoyaltyAppleWalletConfig = NonNullable<
  ReturnType<typeof getLoyaltyAppleWalletConfig>
>;
