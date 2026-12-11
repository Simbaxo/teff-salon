CREATE TABLE "LoyaltyReferralCode" (
    "memberId" INTEGER NOT NULL,
    "code" VARCHAR(22) NOT NULL,

    CONSTRAINT "LoyaltyReferralCode_pkey" PRIMARY KEY ("memberId"),
    CONSTRAINT "LoyaltyReferralCode_memberId_fkey"
        FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id")
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LoyaltyReferralCode_code_check" CHECK ("code" ~ '^[A-Za-z0-9_-]{22}$')
);

CREATE UNIQUE INDEX "LoyaltyReferralCode_code_key" ON "LoyaltyReferralCode"("code");

CREATE TABLE "LoyaltyReferral" (
    "referredMemberId" INTEGER NOT NULL,
    "referrerMemberId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyReferral_pkey" PRIMARY KEY ("referredMemberId"),
    CONSTRAINT "LoyaltyReferral_referredMemberId_fkey"
        FOREIGN KEY ("referredMemberId") REFERENCES "LoyaltyMember"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LoyaltyReferral_referrerMemberId_fkey"
        FOREIGN KEY ("referrerMemberId") REFERENCES "LoyaltyMember"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LoyaltyReferral_distinct_members_check"
        CHECK ("referredMemberId" <> "referrerMemberId")
);

CREATE INDEX "LoyaltyReferral_referrerMemberId_idx" ON "LoyaltyReferral"("referrerMemberId");
