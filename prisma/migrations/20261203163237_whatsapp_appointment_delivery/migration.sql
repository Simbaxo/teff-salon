ALTER TABLE "Booking"
ADD COLUMN "whatsappConsentAt" TIMESTAMP(3),
ADD COLUMN "whatsappConsentPhone" TEXT;

ALTER TYPE "WhatsAppNotificationType"
ADD VALUE 'APPOINTMENT_RESCHEDULE';

ALTER TYPE "WhatsAppNotificationStatus"
ADD VALUE 'ACCEPTED' AFTER 'PROCESSING';

ALTER TABLE "WhatsAppNotification"
ADD COLUMN "providerRequestId" TEXT,
ADD COLUMN "acceptedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "WhatsAppNotification_providerRequestId_key"
ON "WhatsAppNotification"("providerRequestId");