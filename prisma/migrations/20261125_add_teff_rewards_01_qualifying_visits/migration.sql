BEGIN;

-- ======================================================
-- TEFF REWARDS: QUALIFYING VISIT LEDGER
-- ======================================================

-- Extend the existing audit actions.
ALTER TYPE "LoyaltyAuditAction"
ADD VALUE 'VISIT_QUALIFIED';

ALTER TYPE "LoyaltyAuditAction"
ADD VALUE 'VISIT_REVERSED';

-- Create qualifying visit enums.
CREATE TYPE "LoyaltyQualifyingVisitStatus" AS ENUM (
    'QUALIFIED',
    'REVERSED'
);

CREATE TYPE "LoyaltyQualifyingVisitSource" AS ENUM (
    'CHECKOUT',
    'HISTORICAL_IMPORT'
);

-- Create the qualifying visit ledger.
CREATE TABLE "LoyaltyQualifyingVisit" (
    "id" SERIAL NOT NULL,
    "memberId" INTEGER NOT NULL,
    "saleId" INTEGER NOT NULL,

    "status" "LoyaltyQualifyingVisitStatus"
        NOT NULL DEFAULT 'QUALIFIED',

    "source" "LoyaltyQualifyingVisitSource" NOT NULL,

    "visitDate" VARCHAR(10) NOT NULL,

    "qualifyingAmount" INTEGER NOT NULL,
    "minimumQualifyingPurchase" INTEGER NOT NULL,
    "programVersion" INTEGER NOT NULL,

    "visitedAt" TIMESTAMP(3) NOT NULL,

    "qualifiedAt" TIMESTAMP(3)
        NOT NULL DEFAULT CURRENT_TIMESTAMP,

    "stampAwarded" BOOLEAN NOT NULL DEFAULT false,

    "reversedAt" TIMESTAMP(3),
    "reversalReason" TEXT,

    "idempotencyKey" TEXT NOT NULL,

    "createdAt" TIMESTAMP(3)
        NOT NULL DEFAULT CURRENT_TIMESTAMP,

    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyQualifyingVisit_pkey"
        PRIMARY KEY ("id")
);

-- ======================================================
-- UNIQUE CONSTRAINTS AND QUERY INDEXES
-- ======================================================

CREATE UNIQUE INDEX
"LoyaltyQualifyingVisit_idempotencyKey_key"
ON "LoyaltyQualifyingVisit" ("idempotencyKey");

CREATE UNIQUE INDEX
"LoyaltyQualifyingVisit_memberId_saleId_key"
ON "LoyaltyQualifyingVisit" ("memberId", "saleId");

CREATE INDEX
"LoyaltyQualifyingVisit_memberId_status_visitedAt_idx"
ON "LoyaltyQualifyingVisit" (
    "memberId",
    "status",
    "visitedAt"
);

CREATE INDEX
"LoyaltyQualifyingVisit_memberId_visitDate_idx"
ON "LoyaltyQualifyingVisit" (
    "memberId",
    "visitDate"
);

CREATE INDEX
"LoyaltyQualifyingVisit_saleId_idx"
ON "LoyaltyQualifyingVisit" ("saleId");

-- ======================================================
-- FOREIGN KEY PROTECTION
-- ======================================================

ALTER TABLE "LoyaltyQualifyingVisit"
ADD CONSTRAINT "LoyaltyQualifyingVisit_memberId_fkey"
FOREIGN KEY ("memberId")
REFERENCES "LoyaltyMember" ("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "LoyaltyQualifyingVisit"
ADD CONSTRAINT "LoyaltyQualifyingVisit_saleId_fkey"
FOREIGN KEY ("saleId")
REFERENCES "Sale" ("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- ======================================================
-- FINANCIAL INTEGRITY
-- ======================================================

ALTER TABLE "LoyaltyQualifyingVisit"
ADD CONSTRAINT "LoyaltyQualifyingVisit_amounts_check"
CHECK (
    "minimumQualifyingPurchase" > 0
    AND "qualifyingAmount" >= "minimumQualifyingPurchase"
    AND "programVersion" > 0
);

-- ======================================================
-- COLOMBIA-LOCAL DATE INTEGRITY
-- ======================================================

ALTER TABLE "LoyaltyQualifyingVisit"
ADD CONSTRAINT "LoyaltyQualifyingVisit_visit_date_check"
CHECK (
    "visitDate" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND "visitDate" = TO_CHAR(
        "visitDate"::date,
        'YYYY-MM-DD'
    )
    AND "visitDate" = TO_CHAR(
        (
            "visitedAt" AT TIME ZONE 'UTC'
        ) AT TIME ZONE 'America/Bogota',
        'YYYY-MM-DD'
    )
);

-- A visit cannot be qualified before it occurs.
ALTER TABLE "LoyaltyQualifyingVisit"
ADD CONSTRAINT "LoyaltyQualifyingVisit_timestamps_check"
CHECK (
    "qualifiedAt" >= "visitedAt"
    AND (
        "reversedAt" IS NULL
        OR "reversedAt" >= "qualifiedAt"
    )
);

-- ======================================================
-- REVERSAL LIFECYCLE INTEGRITY
-- ======================================================

ALTER TABLE "LoyaltyQualifyingVisit"
ADD CONSTRAINT "LoyaltyQualifyingVisit_reversal_check"
CHECK (
    (
        "status" = 'QUALIFIED'
        AND "reversedAt" IS NULL
        AND "reversalReason" IS NULL
    )
    OR
    (
        "status" = 'REVERSED'
        AND "reversedAt" IS NOT NULL
        AND "reversalReason" IS NOT NULL
        AND LENGTH(TRIM("reversalReason")) > 0
    )
);

-- Prevent empty idempotency identifiers.
ALTER TABLE "LoyaltyQualifyingVisit"
ADD CONSTRAINT "LoyaltyQualifyingVisit_idempotency_check"
CHECK (
    LENGTH(TRIM("idempotencyKey")) > 0
);

-- ======================================================
-- IMMUTABLE ORIGINAL QUALIFICATION SNAPSHOT
-- ======================================================

CREATE FUNCTION "protect_loyalty_qualifying_visit"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF
        OLD."id" IS DISTINCT FROM NEW."id"
        OR OLD."memberId" IS DISTINCT FROM NEW."memberId"
        OR OLD."saleId" IS DISTINCT FROM NEW."saleId"
        OR OLD."source" IS DISTINCT FROM NEW."source"
        OR OLD."visitDate" IS DISTINCT FROM NEW."visitDate"
        OR OLD."qualifyingAmount"
            IS DISTINCT FROM NEW."qualifyingAmount"
        OR OLD."minimumQualifyingPurchase"
            IS DISTINCT FROM NEW."minimumQualifyingPurchase"
        OR OLD."programVersion"
            IS DISTINCT FROM NEW."programVersion"
        OR OLD."visitedAt" IS DISTINCT FROM NEW."visitedAt"
        OR OLD."qualifiedAt" IS DISTINCT FROM NEW."qualifiedAt"
        OR OLD."stampAwarded" IS DISTINCT FROM NEW."stampAwarded"
        OR OLD."idempotencyKey"
            IS DISTINCT FROM NEW."idempotencyKey"
        OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt"
    THEN
        RAISE EXCEPTION
            'TEFF Rewards qualifying visit snapshots are immutable.'
            USING ERRCODE = '55000';
    END IF;

    -- A reversed visit cannot be automatically restored.
    IF OLD."status" = 'REVERSED' THEN
        IF
            NEW."status" IS DISTINCT FROM OLD."status"
            OR NEW."reversedAt"
                IS DISTINCT FROM OLD."reversedAt"
            OR NEW."reversalReason"
                IS DISTINCT FROM OLD."reversalReason"
        THEN
            RAISE EXCEPTION
                'TEFF Rewards reversed visits cannot be modified.'
                USING ERRCODE = '55000';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER
"LoyaltyQualifyingVisit_protect_snapshot"
BEFORE UPDATE
ON "LoyaltyQualifyingVisit"
FOR EACH ROW
EXECUTE FUNCTION "protect_loyalty_qualifying_visit"();

-- ======================================================
-- PREVENT DELETION OF QUALIFYING VISIT HISTORY
-- ======================================================

CREATE FUNCTION "prevent_loyalty_qualifying_visit_deletion"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'TEFF Rewards qualifying visit history cannot be deleted.'
        USING ERRCODE = '55000';

    RETURN NULL;
END;
$$;

CREATE TRIGGER
"LoyaltyQualifyingVisit_prevent_delete"
BEFORE DELETE
ON "LoyaltyQualifyingVisit"
FOR EACH ROW
EXECUTE FUNCTION "prevent_loyalty_qualifying_visit_deletion"();

CREATE TRIGGER
"LoyaltyQualifyingVisit_prevent_truncate"
BEFORE TRUNCATE
ON "LoyaltyQualifyingVisit"
FOR EACH STATEMENT
EXECUTE FUNCTION "prevent_loyalty_qualifying_visit_deletion"();

COMMIT;