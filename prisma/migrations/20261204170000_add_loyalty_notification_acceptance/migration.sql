-- Distinguish provider acceptance from actual message delivery.
ALTER TYPE "LoyaltyNotificationStatus" ADD VALUE 'ACCEPTED' BEFORE 'SENT';

-- Record when the external provider accepted the notification.
ALTER TABLE "LoyaltyNotification"
ADD COLUMN "acceptedAt" TIMESTAMP(3);