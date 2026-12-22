-- Store consented enrollment source categories without backfilling existing members.
CREATE TYPE "LoyaltyEnrollmentSource" AS ENUM ('RECEPTION', 'PHYSICAL_CARD', 'QR_CODE', 'INSTAGRAM', 'WHATSAPP', 'WEBSITE', 'HOTEL', 'AIRBNB', 'REFERRAL', 'GOOGLE_SEARCH', 'GOOGLE_MAPS', 'OTHER_SEARCH', 'OTHER_SOCIAL', 'OTHER_REFERRAL', 'DIRECT_OR_UNKNOWN');

ALTER TABLE "LoyaltyMember"
  ADD COLUMN "enrollmentSource" "LoyaltyEnrollmentSource",
  ADD COLUMN "enrollmentSourceConsentVersion" TEXT,
  ADD COLUMN "enrollmentSourceConsentAt" TIMESTAMP(3);
