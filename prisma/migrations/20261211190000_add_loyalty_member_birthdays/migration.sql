CREATE TABLE "LoyaltyMemberBirthday" (
    "memberId" INTEGER NOT NULL,
    "monthDay" VARCHAR(5) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyMemberBirthday_pkey" PRIMARY KEY ("memberId"),
    CONSTRAINT "LoyaltyMemberBirthday_memberId_fkey"
        FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id")
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LoyaltyMemberBirthday_monthDay_check" CHECK (
        "monthDay" ~ '^(02-(0[1-9]|[12][0-9])|(04|06|09|11)-(0[1-9]|[12][0-9]|30)|(01|03|05|07|08|10|12)-(0[1-9]|[12][0-9]|3[01]))$'
    )
);

CREATE INDEX "LoyaltyMemberBirthday_monthDay_idx"
    ON "LoyaltyMemberBirthday"("monthDay");
