CREATE TABLE "GroupPayment" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupPayment_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Sale" ADD COLUMN "groupPaymentId" UUID;

CREATE INDEX "Sale_groupPaymentId_idx" ON "Sale"("groupPaymentId");

ALTER TABLE "Sale"
    ADD CONSTRAINT "Sale_groupPaymentId_fkey"
    FOREIGN KEY ("groupPaymentId") REFERENCES "GroupPayment"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;