import type { LoyaltyWalletContent } from "../wallet-content";

type AppleWalletField = {
  key: string;
  label: string;
  value: string | number;
};

type AppleWalletStoreCard = {
  headerFields: AppleWalletField[];
  primaryFields: AppleWalletField[];
  secondaryFields: AppleWalletField[];
  auxiliaryFields: AppleWalletField[];
  backFields: AppleWalletField[];
};

// Convert the shared content projection into native
// Apple Wallet store card fields.
export function buildAppleWalletStoreCard(
  content: LoyaltyWalletContent,
): AppleWalletStoreCard {
  if (content.provider !== "APPLE") {
    throw new Error("LOYALTY_APPLE_WALLET_PROVIDER_MISMATCH");
  }

  const commonBackFields: AppleWalletField[] = [
    {
      key: "website",
      label: "TEFF Beauty Salon",
      value: "https://teffbeauty.com",
    },
    {
      key: "location",
      label: "Ubicación",
      value: "El Poblado, Medellín, Colombia",
    },
    {
      key: "eligibility",
      label: "Uso de recompensas",
      value:
        "La disponibilidad y redención de beneficios " +
        "se verifican al momento de realizar el pago.",
    },
  ];

  // Never retain customer information or benefit
  // balances on unavailable or revoked passes.
  if (content.availability === "UNAVAILABLE") {
    return {
      headerFields: [],

      primaryFields: [
        {
          key: "status",
          label: "TEFF Rewards",
          value: content.permanentlyRevoked
            ? "Tarjeta no válida"
            : "No disponible",
        },
      ],

      secondaryFields: [],
      auxiliaryFields: [],

      backFields: [
        {
          key: "membership_status",
          label: "Estado de la tarjeta",
          value: content.permanentlyRevoked
            ? "Esta tarjeta ya no es válida. Ingresa a TEFF Rewards."
            : "Consulta el estado de tu membresía en TEFF Rewards.",
        },
        ...commonBackFields,
      ],
    };
  }

  const remainingStamps = Math.max(
    0,
    content.requiredStamps - content.availableStamps,
  );

  const nextRewardLabel =
    remainingStamps === 0
      ? "Meta alcanzada"
      : `${remainingStamps} ${remainingStamps === 1 ? "sello" : "sellos"}`;

  const earningStatus =
    content.programStatus === "PAUSED"
      ? "Programa pausado"
      : content.canEarnStamps
        ? "Acumulación habilitada"
        : "Acumulación no disponible";

  const redemptionStatus = content.canRedeemRewards
    ? "Puedes utilizar una recompensa."
    : content.availableRewards > 0
      ? "Consulta la disponibilidad de redención."
      : "No tienes recompensas disponibles.";

  return {
    headerFields: [
      {
        key: "rewards",
        label: "RECOMPENSAS",
        value: content.availableRewards,
      },
    ],

    primaryFields: [
      {
        key: "stamps",
        label: "SELLOS ACUMULADOS",
        value: `${content.availableStamps}/` + `${content.requiredStamps}`,
      },
    ],

    secondaryFields: [
      {
        key: "member",
        label: "MIEMBRO",
        value: content.firstName,
      },
      {
        key: "next_reward",
        label: "PRÓXIMA META",
        value: nextRewardLabel,
      },
    ],

    auxiliaryFields: [],

    backFields: [
      {
        key: "earning_status",
        label: "Acumulación de sellos",
        value: earningStatus,
      },
      {
        key: "redemption_status",
        label: "Disponibilidad de recompensas",
        value: redemptionStatus,
      },
      ...commonBackFields,
    ],
  };
}
