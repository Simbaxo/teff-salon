
BEGIN;

-- Add content-based reconciliation metadata.
ALTER TABLE "LoyaltyWalletPass"
ADD COLUMN "syncedContentHash" TEXT,
ADD COLUMN "lastReconciledAt" TIMESTAMP(3),
ADD COLUMN "nextReconcileAt" TIMESTAMP(3);

-- Initialize reconciliation for existing non-revoked passes.
-- Preserve historical revoked passes.
UPDATE "LoyaltyWalletPass"
SET "nextReconcileAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
WHERE "status" IN ('ACTIVE', 'SUSPENDED')
  AND "nextReconcileAt" IS NULL;

-- Support bounded reconciliation candidate discovery.
CREATE INDEX "LoyaltyWalletPass_provider_nextReconcileAt_id_idx"
ON "LoyaltyWalletPass"("provider", "nextReconcileAt", "id");

-- Accept only valid SHA-256 content hashes.
-- NULL represents content that has never been synchronized.
ALTER TABLE "LoyaltyWalletPass"
ADD CONSTRAINT "LoyaltyWalletPass_syncedContentHash_format"
CHECK (
    "syncedContentHash" IS NULL
    OR "syncedContentHash" ~ '^[a-f0-9]{64}$'
);

COMMIT;
