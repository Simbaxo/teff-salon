import type { LoyaltyGoogleWalletConfig } from "./config";

export function buildLoyaltyGoogleWalletClass(
  config: LoyaltyGoogleWalletConfig,
) {
  return {
    id: config.classId,
    issuerName: "TEFF Beauty Salon",
    programName: "TEFF Rewards",
    reviewStatus: "UNDER_REVIEW" as const,
    hexBackgroundColor: "#254F3B",
    enableSmartTap: false,
    multipleDevicesAndHoldersAllowedStatus: "ONE_USER_ALL_DEVICES" as const,
    programLogo: {
      sourceUri: {
        uri: "https://cyzf15heko8thkgl.public.blob.vercel-storage.com/google-wallet-logo.png",
      },
      contentDescription: {
        defaultValue: {
          language: "es-CO",
          value: "Logo de TEFF Beauty Salon",
        },
        translatedValues: [
          {
            language: "en-US",
            value: "TEFF Beauty Salon logo",
          },
        ],
      },
    },
  };
}
