BEGIN;

ALTER TABLE "LoyaltyWalletPass"
    ADD COLUMN "appleUpdateTag" BIGINT,
    ADD COLUMN "applePublishedRevision" INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT "LoyaltyWalletPass_apple_publication_check"
        CHECK (
            ("applePublishedRevision" = 0 AND "appleUpdateTag" IS NULL)
            OR (
                "provider" = 'APPLE'
                AND "applePublishedRevision" BETWEEN 1 AND "revision"
                AND "appleUpdateTag" IS NOT NULL
                AND "appleUpdateTag" > 0
            )
        );

ALTER TABLE "LoyaltyWalletAppleRegistration"
    ADD COLUMN "registrationUpdateTag" BIGINT,
    ADD CONSTRAINT "LoyaltyWalletAppleRegistration_update_tag_check"
        CHECK ("registrationUpdateTag" IS NULL OR "registrationUpdateTag" > 0);

CREATE TABLE "LoyaltyWalletAppleUpdateCounter" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "lastTag" BIGINT NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyWalletAppleUpdateCounter_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LoyaltyWalletAppleUpdateCounter_singleton_check" CHECK ("id" = 1),
    CONSTRAINT "LoyaltyWalletAppleUpdateCounter_last_tag_check" CHECK ("lastTag" >= 0)
);

CREATE INDEX "LoyaltyWalletPass_provider_appleUpdateTag_idx"
    ON "LoyaltyWalletPass" ("provider", "appleUpdateTag");

-- Give existing Apple registrations discovery tags without marking passes as published.
WITH "existingRegistrations" AS (
    SELECT
        registration."deviceId",
        registration."passId",
        ROW_NUMBER() OVER (
            ORDER BY registration."deviceId", registration."passId"
        ) AS "updateTag"
    FROM "LoyaltyWalletAppleRegistration" AS registration
    JOIN "LoyaltyWalletPass" AS pass ON pass."id" = registration."passId"
    WHERE pass."provider" = 'APPLE'
)
UPDATE "LoyaltyWalletAppleRegistration" AS registration
SET "registrationUpdateTag" = existing."updateTag"
FROM "existingRegistrations" AS existing
WHERE registration."deviceId" = existing."deviceId"
  AND registration."passId" = existing."passId";

-- Start at zero on an empty database, or above the backfilled range on the next allocation.
INSERT INTO "LoyaltyWalletAppleUpdateCounter" ("id", "lastTag", "updatedAt")
SELECT
    1,
    COALESCE(MAX("registrationUpdateTag"), 0),
    CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
FROM "LoyaltyWalletAppleRegistration";

COMMIT;