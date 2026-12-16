import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BOOKING_ATTRIBUTION_CONSENT_VERSION,
  classifyAcquisitionChannel,
  isBookingAcquisitionChannel,
  resolveBookingAttribution,
} from "../src/lib/booking/acquisition-channel";

function classify(search = "", referrer = "") {
  return classifyAcquisitionChannel({
    search,
    referrer,
    origin: "https://teffbeauty.com",
  });
}

const cases = [
  ["Google Maps tag", "?utm_source=google_maps", "", "GOOGLE_MAPS"],
  [
    "Google Business Profile tag",
    "?utm_source=google_business_profile",
    "",
    "GOOGLE_MAPS",
  ],
  [
    "Google Maps medium",
    "?utm_source=google&utm_medium=maps",
    "",
    "GOOGLE_MAPS",
  ],
  [
    "Google Search tag",
    "?utm_source=google&utm_medium=organic",
    "",
    "GOOGLE_SEARCH",
  ],
  ["Google Search referral", "", "https://www.google.com.co/", "GOOGLE_SEARCH"],
  [
    "Google Maps referral",
    "",
    "https://www.google.com/maps/place/TEFF",
    "GOOGLE_MAPS",
  ],
  [
    "Google Maps short link",
    "",
    "https://maps.app.goo.gl/example",
    "GOOGLE_MAPS",
  ],
  ["Instagram tag", "?utm_source=instagram", "", "INSTAGRAM"],
  ["Instagram referral", "", "https://l.instagram.com/", "INSTAGRAM"],
  ["WhatsApp tag", "?utm_source=whatsapp", "", "WHATSAPP"],
  ["WhatsApp referral", "", "https://web.whatsapp.com/", "WHATSAPP"],
  ["QR code", "?utm_source=qr_code", "", "QR_CODE"],
  ["Bing referral", "", "https://www.bing.com/", "OTHER_SEARCH"],
  ["Facebook referral", "", "https://l.facebook.com/", "OTHER_SOCIAL"],
  ["TikTok tag", "?utm_source=tiktok", "", "OTHER_SOCIAL"],
  ["Other external referral", "", "https://example.com/", "OTHER_REFERRAL"],
  ["Direct visit", "", "", "DIRECT_OR_UNKNOWN"],
  ["Internal navigation", "", "https://teffbeauty.com/en", "DIRECT_OR_UNKNOWN"],
  ["Malformed referral", "", "invalid-url", "DIRECT_OR_UNKNOWN"],
  ["Non-HTTP referral", "", "file:///example", "DIRECT_OR_UNKNOWN"],
  ["Unknown campaign tag", "?utm_source=unknown", "", "DIRECT_OR_UNKNOWN"],
  ["Case-insensitive campaign tag", "?utm_source=INSTAGRAM", "", "INSTAGRAM"],
  [
    "Explicit tag overrides referral",
    "?utm_source=qr",
    "https://www.google.com/",
    "QR_CODE",
  ],
  [
    "Fake Google hostname",
    "",
    "https://google.com.example.org/",
    "OTHER_REFERRAL",
  ],
] as const;

for (const [name, search, referrer, expected] of cases) {
  test(`classifies ${name}`, () => {
    assert.equal(classify(search, referrer), expected);
  });
}

test("accepts every supported acquisition channel", () => {
  for (const channel of [
    "GOOGLE_SEARCH",
    "GOOGLE_MAPS",
    "INSTAGRAM",
    "WHATSAPP",
    "QR_CODE",
    "OTHER_SEARCH",
    "OTHER_SOCIAL",
    "OTHER_REFERRAL",
    "DIRECT_OR_UNKNOWN",
  ]) {
    assert.equal(isBookingAcquisitionChannel(channel), true);
  }
});

test("rejects invalid acquisition channels", () => {
  for (const value of [
    null,
    undefined,
    "",
    "WEB",
    "INTERNAL",
    "instagram",
    "INVALID",
    123,
    {},
    [],
  ]) {
    assert.equal(isBookingAcquisitionChannel(value), false);
  }
});

test("records attribution with the current authorization version", () => {
  assert.deepEqual(
    resolveBookingAttribution(
      "GOOGLE_MAPS",
      BOOKING_ATTRIBUTION_CONSENT_VERSION,
    ),
    {
      acquisitionChannel: "GOOGLE_MAPS",
      acquisitionConsentVersion: BOOKING_ATTRIBUTION_CONSENT_VERSION,
    },
  );
});

test("does not record attribution without authorization", () => {
  assert.deepEqual(resolveBookingAttribution("INSTAGRAM", undefined), {
    acquisitionChannel: null,
    acquisitionConsentVersion: null,
  });
});

test("rejects outdated or invalid authorization versions", () => {
  for (const version of [null, "", true, "booking-attribution-v0.1"]) {
    assert.deepEqual(resolveBookingAttribution("WHATSAPP", version), {
      acquisitionChannel: null,
      acquisitionConsentVersion: null,
    });
  }
});

test("does not record invalid channels with valid authorization", () => {
  assert.deepEqual(
    resolveBookingAttribution(
      "INVALID_CHANNEL",
      BOOKING_ATTRIBUTION_CONSENT_VERSION,
    ),
    {
      acquisitionChannel: null,
      acquisitionConsentVersion: null,
    },
  );
});
