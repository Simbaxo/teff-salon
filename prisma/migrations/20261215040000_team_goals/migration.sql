CREATE TABLE "TeamGoalMonth" (
  "month" TEXT PRIMARY KEY,
  "plan" JSONB NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "updatedBy" INTEGER NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "result" JSONB,
  "approvedAt" TIMESTAMP(3),
  "approvedBy" INTEGER
);
