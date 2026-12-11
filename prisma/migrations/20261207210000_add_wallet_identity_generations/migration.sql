
BEGIN;

-- Prevent concurrent writes during the schema transition.
LOCK TABLE "LoyaltyWalletPass" IN ACCESS EXCLUSIVE MODE;

-- Existing passes must not receive fabricated identity fingerprints.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "LoyaltyWalletPass") THEN
        RAISE EXCEPTION
            'Wallet identity migration requires an empty pass table';
    END IF;
END $$;

-- Add identity-bound pass generations.
ALTER TABLE "LoyaltyWalletPass"
ADD COLUMN "generation" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "identityFingerprint" TEXT NOT NULL;

-- Replace the original one-pass-per-provider constraint.
DROP INDEX "LoyaltyWalletPass_memberId_provider_key";

-- Prevent duplicate historical generations.
CREATE UNIQUE INDEX "LoyaltyWalletPass_memberId_provider_generation_key"
ON "LoyaltyWalletPass"("memberId", "provider", "generation");

-- Support membership and provider lifecycle queries.
CREATE INDEX "LoyaltyWalletPass_memberId_provider_status_idx"
ON "LoyaltyWalletPass"("memberId", "provider", "status");

-- Allow historical revoked passes while enforcing
-- at most one current pass per membership and provider.
CREATE UNIQUE INDEX "LoyaltyWalletPass_current_provider_key"
ON "LoyaltyWalletPass"("memberId", "provider")
WHERE "status" IN ('ACTIVE', 'SUSPENDED');

-- Enforce valid generation numbers.
ALTER TABLE "LoyaltyWalletPass"
ADD CONSTRAINT "LoyaltyWalletPass_generation_positive"
CHECK ("generation" > 0);

-- Enforce the expected HMAC-SHA256 fingerprint format.
ALTER TABLE "LoyaltyWalletPass"
ADD CONSTRAINT "LoyaltyWalletPass_identityFingerprint_format"
CHECK ("identityFingerprint" ~ '^[a-f0-9]{64}$');

COMMIT;
