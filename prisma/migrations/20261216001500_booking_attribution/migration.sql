BEGIN;

CREATE TYPE "BookingAcquisitionChannel" AS ENUM (
    'GOOGLE_SEARCH',
    'GOOGLE_MAPS',
    'INSTAGRAM',
    'WHATSAPP',
    'QR_CODE',
    'OTHER_SEARCH',
    'OTHER_SOCIAL',
    'OTHER_REFERRAL',
    'DIRECT_OR_UNKNOWN'
);

ALTER TABLE "Booking"
ADD COLUMN "acquisitionChannel" "BookingAcquisitionChannel";

CREATE INDEX "Booking_createdAt_idx"
ON "Booking"("createdAt");

COMMIT;
