import { classifyAcquisitionChannel } from "../booking/acquisition-channel";

export const REWARDS_ATTRIBUTION_CONSENT_VERSION = "rewards-attribution-v1.0";

export const REWARDS_ENROLLMENT_SOURCE_LABELS = {
  RECEPTION: "Recepción",
  PHYSICAL_CARD: "Tarjeta física / NFC",
  QR_CODE: "Código QR",
  INSTAGRAM: "Instagram",
  WHATSAPP: "WhatsApp",
  WEBSITE: "Sitio web TEFF",
  HOTEL: "Hoteles",
  AIRBNB: "Airbnb",
  REFERRAL: "Referidos",
  GOOGLE_SEARCH: "Google",
  GOOGLE_MAPS: "Google Maps",
  OTHER_SEARCH: "Otros buscadores",
  OTHER_SOCIAL: "Otras redes sociales",
  OTHER_REFERRAL: "Otros sitios",
  DIRECT_OR_UNKNOWN: "Directo / desconocido",
} as const;

export type RewardsEnrollmentSource =
  keyof typeof REWARDS_ENROLLMENT_SOURCE_LABELS;

const taggedSources: Record<string, RewardsEnrollmentSource> = {
  reception: "RECEPTION",
  checkout: "RECEPTION",
  recepcion: "RECEPTION",
  nfc: "PHYSICAL_CARD",
  physical_card: "PHYSICAL_CARD",
  rewards_card: "PHYSICAL_CARD",
  website: "WEBSITE",
  teff_website: "WEBSITE",
  hotel: "HOTEL",
  hotels: "HOTEL",
  airbnb: "AIRBNB",
  referral: "REFERRAL",
};

export function isRewardsEnrollmentSource(
  value: unknown,
): value is RewardsEnrollmentSource {
  return (
    typeof value === "string" &&
    Object.hasOwn(REWARDS_ENROLLMENT_SOURCE_LABELS, value)
  );
}

// Classifies into a fixed category only. Never persist URLs or raw tags.
export function classifyRewardsEnrollmentSource(input: {
  search: string;
  referrer: string;
  origin: string;
  hasReferralLink?: boolean;
}): RewardsEnrollmentSource {
  const params = new URLSearchParams(input.search);
  const tag = (params.get("utm_source") ?? "").trim().toLowerCase();

  if (Object.hasOwn(taggedSources, tag)) return taggedSources[tag];

  // Explicit, recognized campaign tags take priority over a referrer.
  const tagged = classifyAcquisitionChannel({
    search: input.search,
    referrer: "",
    origin: input.origin,
  });
  if (tagged !== "DIRECT_OR_UNKNOWN") return tagged;
  if (input.hasReferralLink) return "REFERRAL";

  try {
    const from = new URL(input.referrer);
    if (
      (from.protocol === "https:" || from.protocol === "http:") &&
      (from.origin === input.origin ||
        from.hostname === "teffbeauty.com" ||
        from.hostname === "www.teffbeauty.com") &&
      !from.pathname.startsWith("/rewards")
    ) {
      return "WEBSITE";
    }
  } catch {
    // Missing or malformed referrer is normal, particularly for QR scans.
  }

  return classifyAcquisitionChannel(input);
}

export function resolveRewardsEnrollmentAttribution(
  source: unknown,
  consentVersion: unknown,
  now: Date,
) {
  if (
    consentVersion !== REWARDS_ATTRIBUTION_CONSENT_VERSION ||
    !isRewardsEnrollmentSource(source)
  ) {
    return {
      enrollmentSource: null,
      enrollmentSourceConsentVersion: null,
      enrollmentSourceConsentAt: null,
    };
  }

  return {
    enrollmentSource: source,
    enrollmentSourceConsentVersion: REWARDS_ATTRIBUTION_CONSENT_VERSION,
    enrollmentSourceConsentAt: now,
  };
}
