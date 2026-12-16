import type { BookingAcquisitionChannel } from "@/generated/prisma/enums";

export const BOOKING_ATTRIBUTION_CONSENT_VERSION = "booking-attribution-v1.0";

const CHANNELS = [
  "GOOGLE_SEARCH",
  "GOOGLE_MAPS",
  "INSTAGRAM",
  "WHATSAPP",
  "QR_CODE",
  "OTHER_SEARCH",
  "OTHER_SOCIAL",
  "OTHER_REFERRAL",
  "DIRECT_OR_UNKNOWN",
] as const satisfies readonly BookingAcquisitionChannel[];

export function isBookingAcquisitionChannel(
  value: unknown,
): value is BookingAcquisitionChannel {
  return (
    typeof value === "string" && (CHANNELS as readonly string[]).includes(value)
  );
}

export function resolveBookingAttribution(
  channel: unknown,
  consentVersion: unknown,
) {
  if (
    consentVersion !== BOOKING_ATTRIBUTION_CONSENT_VERSION ||
    !isBookingAcquisitionChannel(channel)
  ) {
    return {
      acquisitionChannel: null,
      acquisitionConsentVersion: null,
    };
  }

  return {
    acquisitionChannel: channel,
    acquisitionConsentVersion: BOOKING_ATTRIBUTION_CONSENT_VERSION,
  };
}

function matchesHost(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function classifyAcquisitionChannel({
  search,
  referrer,
  origin,
}: {
  search: string;
  referrer: string;
  origin: string;
}): BookingAcquisitionChannel {
  const params = new URLSearchParams(search);

  const source = (params.get("utm_source") ?? "").trim().toLowerCase();

  const medium = (params.get("utm_medium") ?? "").trim().toLowerCase();

  // Explicit campaign links take priority over browser referrals.
  if (
    source === "google_maps" ||
    source === "google_business_profile" ||
    (source === "google" && medium === "maps")
  ) {
    return "GOOGLE_MAPS";
  }

  if (source === "google") {
    return "GOOGLE_SEARCH";
  }

  if (source === "instagram") {
    return "INSTAGRAM";
  }

  if (source === "whatsapp") {
    return "WHATSAPP";
  }

  if (source === "qr" || source === "qr_code") {
    return "QR_CODE";
  }

  if (["bing", "yahoo", "duckduckgo"].includes(source)) {
    return "OTHER_SEARCH";
  }

  if (
    ["facebook", "tiktok", "threads", "youtube", "pinterest"].includes(source)
  ) {
    return "OTHER_SOCIAL";
  }

  // Referrer-based attribution when no recognized tag is present.
  try {
    const url = new URL(referrer);

    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return "DIRECT_OR_UNKNOWN";
    }

    const host = url.hostname.toLowerCase();

    if (url.origin === origin || matchesHost(host, "teffbeauty.com")) {
      return "DIRECT_OR_UNKNOWN";
    }

    const isGoogle = [
      "google.com",
      "google.com.co",
      "google.co.uk",
      "google.es",
      "google.ca",
      "google.com.mx",
    ].some((domain) => matchesHost(host, domain));

    if (
      host === "maps.app.goo.gl" ||
      (isGoogle &&
        (host.startsWith("maps.") ||
          url.pathname === "/maps" ||
          url.pathname.startsWith("/maps/")))
    ) {
      return "GOOGLE_MAPS";
    }

    if (isGoogle) {
      return "GOOGLE_SEARCH";
    }

    if (matchesHost(host, "instagram.com")) {
      return "INSTAGRAM";
    }

    if (matchesHost(host, "whatsapp.com") || host === "wa.me") {
      return "WHATSAPP";
    }

    if (
      ["bing.com", "yahoo.com", "duckduckgo.com"].some((domain) =>
        matchesHost(host, domain),
      )
    ) {
      return "OTHER_SEARCH";
    }

    if (
      [
        "facebook.com",
        "fb.com",
        "tiktok.com",
        "threads.net",
        "youtube.com",
        "pinterest.com",
      ].some((domain) => matchesHost(host, domain))
    ) {
      return "OTHER_SOCIAL";
    }

    return "OTHER_REFERRAL";
  } catch {
    return "DIRECT_OR_UNKNOWN";
  }
}
