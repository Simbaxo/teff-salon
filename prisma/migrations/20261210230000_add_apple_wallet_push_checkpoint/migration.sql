BEGIN;

ALTER TABLE "LoyaltyWalletSyncJob"
    ADD COLUMN "applePushCursor" TEXT,
    ADD COLUMN "applePushRevision" INTEGER,
    ADD CONSTRAINT "LoyaltyWalletSyncJob_apple_push_checkpoint_check"
        CHECK (
            ("applePushCursor" IS NULL AND "applePushRevision" IS NULL)
            OR (
                "applePushCursor" IS NOT NULL
                AND "applePushRevision" IS NOT NULL
                AND "applePushRevision" BETWEEN 1 AND "targetRevision"
            )
        );

COMMIT;