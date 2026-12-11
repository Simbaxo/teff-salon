import { isLoyaltyWalletProviderEnabled } from "../wallet-config";
import { isValidLoyaltyWalletPassId } from "../wallet-security";

export function getLoyaltyGoogleWalletConfig() {
  if (!isLoyaltyWalletProviderEnabled("GOOGLE")) {
    return null;
  }

  // Keep the issuer ID as a string to preserve all of its digits.
  const issuerId = process.env.TEFF_LOYALTY_GOOGLE_WALLET_ISSUER_ID?.trim();

  if (!issuerId || !/^[1-9]\d*$/.test(issuerId)) {
    throw new Error("LOYALTY_GOOGLE_WALLET_INVALID_ISSUER_ID");
  }

  return {
    issuerId,
    classId: `${issuerId}.teff_rewards`,
  };
}

export type LoyaltyGoogleWalletConfig = NonNullable<
  ReturnType<typeof getLoyaltyGoogleWalletConfig>
>;

export function buildLoyaltyGoogleWalletObjectId(
  config: LoyaltyGoogleWalletConfig,
  passId: string,
): string {
  if (!isValidLoyaltyWalletPassId(passId)) {
    throw new Error("LOYALTY_GOOGLE_WALLET_INVALID_PASS_ID");
  }

  return `${config.issuerId}.teff_rewards_${passId}`;
}
