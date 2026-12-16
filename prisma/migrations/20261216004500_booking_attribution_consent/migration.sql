BEGIN;

ALTER TABLE "Booking"
ADD COLUMN "acquisitionConsentVersion" TEXT;

COMMIT;