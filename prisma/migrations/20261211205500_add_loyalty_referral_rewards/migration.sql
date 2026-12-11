ALTER TYPE "LoyaltyRewardType" ADD VALUE 'REFERRAL';

ALTER TABLE "LoyaltyReferral"
    ADD COLUMN "qualifyingSaleId" INTEGER,
    ADD COLUMN "rewardId" INTEGER,
    ADD CONSTRAINT "LoyaltyReferral_qualifyingSaleId_fkey"
        FOREIGN KEY ("qualifyingSaleId") REFERENCES "Sale"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "LoyaltyReferral_rewardId_fkey"
        FOREIGN KEY ("rewardId") REFERENCES "LoyaltyReward"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "LoyaltyReferral_reward_requires_sale_check"
        CHECK (("rewardId" IS NULL) = ("qualifyingSaleId" IS NULL));

CREATE UNIQUE INDEX "LoyaltyReferral_qualifyingSaleId_key" ON "LoyaltyReferral"("qualifyingSaleId");
CREATE UNIQUE INDEX "LoyaltyReferral_rewardId_key" ON "LoyaltyReferral"("rewardId");
