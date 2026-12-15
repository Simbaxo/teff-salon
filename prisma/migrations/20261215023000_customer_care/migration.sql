ALTER TABLE "Customer" ADD COLUMN "preferences" JSONB, ADD COLUMN "noOutreach" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "CustomerEvent" (
  "id" SERIAL PRIMARY KEY,
  "customerId" INTEGER NOT NULL REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "kind" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "due" TEXT,
  "audit" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "CustomerEvent_customerId_id_idx" ON "CustomerEvent"("customerId","id");
