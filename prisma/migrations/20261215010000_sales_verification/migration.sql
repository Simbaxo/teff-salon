CREATE TABLE "TechnicianSalesCheck" (
 "weekStart" DATE NOT NULL, "employeeId" INTEGER NOT NULL,
 "fingerprint" TEXT NOT NULL, "verified" BOOLEAN NOT NULL, "note" TEXT NOT NULL,
 "reviewerId" INTEGER NOT NULL, "reviewerName" TEXT NOT NULL,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 PRIMARY KEY ("weekStart", "employeeId")
);
CREATE TABLE "SaleCorrection" (
 "id" SERIAL PRIMARY KEY, "saleId" INTEGER NOT NULL, "ownerId" INTEGER NOT NULL,
 "ownerName" TEXT NOT NULL, "reason" TEXT NOT NULL, "before" JSONB NOT NULL,
 "after" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SaleCorrection_saleId_idx" ON "SaleCorrection"("saleId");
