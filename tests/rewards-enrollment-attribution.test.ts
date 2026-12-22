import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classifyRewardsEnrollmentSource,
  resolveRewardsEnrollmentAttribution,
  REWARDS_ATTRIBUTION_CONSENT_VERSION,
} from "../src/lib/loyalty/enrollment-attribution";

function classify(search = "", referrer = "", hasReferralLink = false) {
  return classifyRewardsEnrollmentSource({ search, referrer, origin: "https://teffbeauty.com", hasReferralLink });
}

const cases = [
  ["?utm_source=reception", "https://instagram.com/", false, "RECEPTION"],
  ["?utm_source=nfc", "", false, "PHYSICAL_CARD"],
  ["?utm_source=hotel", "", false, "HOTEL"],
  ["?utm_source=airbnb", "", false, "AIRBNB"],
  ["?utm_source=Instagram", "", false, "INSTAGRAM"],
  ["?utm_source=whatsapp", "", false, "WHATSAPP"],
  ["?utm_source=website", "", false, "WEBSITE"],
  ["?utm_source=qr", "", false, "QR_CODE"],
  ["?utm_source=google_maps", "", false, "GOOGLE_MAPS"],
  ["", "https://teffbeauty.com/book", false, "WEBSITE"],
  ["", "https://teffbeauty.com/rewards", false, "DIRECT_OR_UNKNOWN"],
  ["", "https://l.instagram.com/", false, "INSTAGRAM"],
  ["", "", true, "REFERRAL"],
  ["?utm_source=reception", "", true, "RECEPTION"],
  ["?utm_source=__proto__", "", false, "DIRECT_OR_UNKNOWN"],
  ["", "", false, "DIRECT_OR_UNKNOWN"],
  ["", "https://teffbeauty.com.example.org/", false, "OTHER_REFERRAL"],
] as const;

for (const [search, referrer, referral, expected] of cases) {
  test(`classifies ${expected}: ${search || referrer || referral}`, () => {
    assert.equal(classify(search, referrer, referral), expected);
  });
}

test("requires current consent and a known category", () => {
  const now = new Date("2026-12-21T00:00:00Z");
  const empty = { enrollmentSource: null, enrollmentSourceConsentVersion: null, enrollmentSourceConsentAt: null };
  assert.deepEqual(resolveRewardsEnrollmentAttribution("RECEPTION", undefined, now), empty);
  assert.deepEqual(resolveRewardsEnrollmentAttribution("RECEPTION", "outdated", now), empty);
  assert.deepEqual(resolveRewardsEnrollmentAttribution("https://example.com/private", REWARDS_ATTRIBUTION_CONSENT_VERSION, now), empty);
  assert.deepEqual(resolveRewardsEnrollmentAttribution("RECEPTION", REWARDS_ATTRIBUTION_CONSENT_VERSION, now), {
    enrollmentSource: "RECEPTION",
    enrollmentSourceConsentVersion: REWARDS_ATTRIBUTION_CONSENT_VERSION,
    enrollmentSourceConsentAt: now,
  });
});
