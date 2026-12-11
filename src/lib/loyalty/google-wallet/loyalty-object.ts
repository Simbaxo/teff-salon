import { buildLoyaltyWalletContent } from "../wallet-content";
import type { LoyaltyWalletSyncData } from "../wallet-sync-data";
import {
  buildLoyaltyGoogleWalletObjectId,
  type LoyaltyGoogleWalletConfig,
} from "./config";

function localized(es: string, en: string) {
  return {
    defaultValue: { language: "es-CO", value: es },
    translatedValues: [{ language: "en-US", value: en }],
  };
}

export function buildLoyaltyGoogleWalletObject(
  config: LoyaltyGoogleWalletConfig,
  data: LoyaltyWalletSyncData,
) {
  const content = buildLoyaltyWalletContent(data);

  if (content.provider !== "GOOGLE") {
    throw new Error("LOYALTY_GOOGLE_WALLET_PROVIDER_MISMATCH");
  }

  const identity = {
    id: buildLoyaltyGoogleWalletObjectId(config, content.passId),
    classId: config.classId,
  };

  if (content.availability === "UNAVAILABLE") {
    return {
      ...identity,
      state: "INACTIVE" as const,
      textModulesData: [
        {
          id: "status",
          localizedHeader: localized("Estado", "Status"),
          localizedBody: localized(
            "Tu tarjeta TEFF Rewards no está disponible.",
            "Your TEFF Rewards card is unavailable.",
          ),
        },
      ],
    };
  }

  const earning = content.canEarnStamps
    ? ["Puedes acumular sellos.", "You can earn stamps."]
    : [
        "No puedes acumular sellos por ahora.",
        "You can’t earn stamps right now.",
      ];

  const redemption = content.canRedeemRewards
    ? ["Puedes canjear una recompensa.", "You can redeem a reward."]
    : [
        "No hay canjes disponibles por ahora.",
        "Redemption is unavailable right now.",
      ];

  return {
    ...identity,
    state: "ACTIVE" as const,
    accountName: content.firstName,
    loyaltyPoints: {
      localizedLabel: localized("Sellos", "Stamps"),
      balance: {
        string: `${content.availableStamps}/${content.requiredStamps}`,
      },
    },
    secondaryLoyaltyPoints: {
      localizedLabel: localized("Premios", "Rewards"),
      balance: { int: content.availableRewards },
    },
    barcode: {
      type: "QR_CODE" as const,
      value: `https://teffbeauty.com/rewards/card/${content.passId}`,
      alternateText: "teffbeauty.com/rewards",
    },
    textModulesData: [
      {
        id: "status",
        localizedHeader: localized("Estado", "Status"),
        localizedBody: localized(
          `${earning[0]} ${redemption[0]}`,
          `${earning[1]} ${redemption[1]}`,
        ),
      },
    ],
  };
}
