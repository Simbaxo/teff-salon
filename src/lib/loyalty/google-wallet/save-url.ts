import {
  buildLoyaltyGoogleWalletObjectId,
  type LoyaltyGoogleWalletConfig,
} from "./config";
import {
  signLoyaltyGoogleWalletJwt,
  type GoogleWalletServiceAccount,
} from "./service-account";

export function buildLoyaltyGoogleWalletSaveUrl(
  config: LoyaltyGoogleWalletConfig,
  account: GoogleWalletServiceAccount,
  passId: string,
): string {
  const id = buildLoyaltyGoogleWalletObjectId(config, passId);

  // Reference the remote object without embedding member data in the URL.
  const jwt = signLoyaltyGoogleWalletJwt(account, {
    aud: "google",
    typ: "savetowallet",
    iat: Math.floor(Date.now() / 1000),
    origins: ["https://teffbeauty.com"],
    payload: { loyaltyObjects: [{ id }] },
  });

  return `https://pay.google.com/gp/v/save/${jwt}`;
}
