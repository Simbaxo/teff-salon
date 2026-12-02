-- AlterTable
ALTER TABLE "LoyaltyVerification" ADD COLUMN     "requestIpHash" VARCHAR(64);

-- CreateIndex
CREATE INDEX "LoyaltyVerification_requestIpHash_createdAt_idx" ON "LoyaltyVerification"("requestIpHash", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyVerification_createdAt_idx" ON "LoyaltyVerification"("createdAt");
