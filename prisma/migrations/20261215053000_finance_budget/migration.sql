CREATE TABLE "FinanceBudget" (
    "month" TEXT PRIMARY KEY,
    "limits" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedById" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
