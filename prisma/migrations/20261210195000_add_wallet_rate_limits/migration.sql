
-- CreateTable
CREATE TABLE "LoyaltyWalletRateLimit" (
    "key" VARCHAR(64) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyWalletRateLimit_pkey"
        PRIMARY KEY ("key"),

    CONSTRAINT "LoyaltyWalletRateLimit_key_check"
        CHECK ("key" ~ '^[a-f0-9]{64}$'),

    CONSTRAINT "LoyaltyWalletRateLimit_count_check"
        CHECK ("count" >= 0),

    CONSTRAINT "LoyaltyWalletRateLimit_window_check"
        CHECK ("expiresAt" > "windowStartedAt")
);

-- CreateIndex
CREATE INDEX "LoyaltyWalletRateLimit_expiresAt_idx"
ON "LoyaltyWalletRateLimit"("expiresAt");
