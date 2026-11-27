-- CreateEnum
CREATE TYPE "SaleRefundRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "SaleRefundEvidenceType" AS ENUM ('MANUAL_VERIFIED', 'PROVIDER_CONFIRMED');

-- CreateEnum
CREATE TYPE "SaleRefundPaymentMethod" AS ENUM ('CASH', 'BOLD', 'TRANSFER', 'OTHER');

-- CreateEnum
CREATE TYPE "SaleRefundReconciliationStatus" AS ENUM ('PENDING', 'REQUIRES_REVIEW', 'COMPLETED');

-- CreateTable
CREATE TABLE "SaleRefundRequest" (
    "id" SERIAL NOT NULL,
    "saleId" INTEGER NOT NULL,
    "requestedAmount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "SaleRefundRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requestedByUserId" INTEGER NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedByUserId" INTEGER,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "approvedAmount" INTEGER,
    "cancelledByUserId" INTEGER,
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SaleRefundRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleRefund" (
    "id" SERIAL NOT NULL,
    "saleId" INTEGER NOT NULL,
    "requestId" INTEGER NOT NULL,
    "originalSaleTotal" INTEGER NOT NULL,
    "previouslyRefundedAmount" INTEGER NOT NULL,
    "refundedAmount" INTEGER NOT NULL,
    "cumulativeRefundedAmount" INTEGER NOT NULL,
    "remainingSaleAmount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "evidenceType" "SaleRefundEvidenceType" NOT NULL,
    "evidenceReference" TEXT NOT NULL,
    "evidenceNote" TEXT,
    "refundedAt" TIMESTAMP(3) NOT NULL,
    "recordedByUserId" INTEGER NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "loyaltyReconciliation" "SaleRefundReconciliationStatus" NOT NULL DEFAULT 'PENDING',
    "commissionReconciliation" "SaleRefundReconciliationStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SaleRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleRefundPayment" (
    "id" SERIAL NOT NULL,
    "refundId" INTEGER NOT NULL,
    "saleId" INTEGER NOT NULL,
    "originalPaymentId" INTEGER NOT NULL,
    "paymentMethod" "SaleRefundPaymentMethod" NOT NULL,
    "amount" INTEGER NOT NULL,
    "paymentReference" TEXT,
    "cashMovementId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SaleRefundPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleRefundItem" (
    "id" SERIAL NOT NULL,
    "refundId" INTEGER NOT NULL,
    "saleId" INTEGER NOT NULL,
    "originalLineItemId" INTEGER NOT NULL,
    "itemType" TEXT NOT NULL,
    "originalUnitPrice" INTEGER NOT NULL,
    "refundedAmount" INTEGER NOT NULL,
    "loyaltyEligible" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SaleRefundItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SaleRefundRequest_idempotencyKey_key" ON "SaleRefundRequest"("idempotencyKey");

-- CreateIndex
CREATE INDEX "SaleRefundRequest_saleId_status_idx" ON "SaleRefundRequest"("saleId", "status");

-- CreateIndex
CREATE INDEX "SaleRefundRequest_status_createdAt_idx" ON "SaleRefundRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SaleRefundRequest_requestedByUserId_idx" ON "SaleRefundRequest"("requestedByUserId");

-- CreateIndex
CREATE INDEX "SaleRefundRequest_decidedByUserId_idx" ON "SaleRefundRequest"("decidedByUserId");

-- CreateIndex
CREATE INDEX "SaleRefundRequest_cancelledByUserId_idx" ON "SaleRefundRequest"("cancelledByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleRefundRequest_id_saleId_key" ON "SaleRefundRequest"("id", "saleId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleRefund_requestId_key" ON "SaleRefund"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleRefund_idempotencyKey_key" ON "SaleRefund"("idempotencyKey");

-- CreateIndex
CREATE INDEX "SaleRefund_saleId_refundedAt_idx" ON "SaleRefund"("saleId", "refundedAt");

-- CreateIndex
CREATE INDEX "SaleRefund_refundedAt_idx" ON "SaleRefund"("refundedAt");

-- CreateIndex
CREATE INDEX "SaleRefund_recordedByUserId_idx" ON "SaleRefund"("recordedByUserId");

-- CreateIndex
CREATE INDEX "SaleRefund_loyaltyReconciliation_idx" ON "SaleRefund"("loyaltyReconciliation");

-- CreateIndex
CREATE INDEX "SaleRefund_commissionReconciliation_idx" ON "SaleRefund"("commissionReconciliation");

-- CreateIndex
CREATE UNIQUE INDEX "SaleRefund_id_saleId_key" ON "SaleRefund"("id", "saleId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleRefund_requestId_saleId_key" ON "SaleRefund"("requestId", "saleId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleRefundPayment_cashMovementId_key" ON "SaleRefundPayment"("cashMovementId");

-- CreateIndex
CREATE INDEX "SaleRefundPayment_refundId_idx" ON "SaleRefundPayment"("refundId");

-- CreateIndex
CREATE INDEX "SaleRefundPayment_originalPaymentId_idx" ON "SaleRefundPayment"("originalPaymentId");

-- CreateIndex
CREATE INDEX "SaleRefundItem_originalLineItemId_idx" ON "SaleRefundItem"("originalLineItemId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleRefundItem_refundId_originalLineItemId_key" ON "SaleRefundItem"("refundId", "originalLineItemId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleLineItem_id_saleId_key" ON "SaleLineItem"("id", "saleId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_id_saleId_key" ON "Payment"("id", "saleId");

-- AddForeignKey
ALTER TABLE "SaleRefundRequest" ADD CONSTRAINT "SaleRefundRequest_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefundRequest" ADD CONSTRAINT "SaleRefundRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefundRequest" ADD CONSTRAINT "SaleRefundRequest_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefundRequest" ADD CONSTRAINT "SaleRefundRequest_cancelledByUserId_fkey" FOREIGN KEY ("cancelledByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefund" ADD CONSTRAINT "SaleRefund_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefund" ADD CONSTRAINT "SaleRefund_requestId_saleId_fkey" FOREIGN KEY ("requestId", "saleId") REFERENCES "SaleRefundRequest"("id", "saleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefund" ADD CONSTRAINT "SaleRefund_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefundPayment" ADD CONSTRAINT "SaleRefundPayment_refundId_saleId_fkey" FOREIGN KEY ("refundId", "saleId") REFERENCES "SaleRefund"("id", "saleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefundPayment" ADD CONSTRAINT "SaleRefundPayment_originalPaymentId_saleId_fkey" FOREIGN KEY ("originalPaymentId", "saleId") REFERENCES "Payment"("id", "saleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefundPayment" ADD CONSTRAINT "SaleRefundPayment_cashMovementId_fkey" FOREIGN KEY ("cashMovementId") REFERENCES "CashMovement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefundItem" ADD CONSTRAINT "SaleRefundItem_refundId_saleId_fkey" FOREIGN KEY ("refundId", "saleId") REFERENCES "SaleRefund"("id", "saleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleRefundItem" ADD CONSTRAINT "SaleRefundItem_originalLineItemId_saleId_fkey" FOREIGN KEY ("originalLineItemId", "saleId") REFERENCES "SaleLineItem"("id", "saleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Financial integrity: refund requests.

ALTER TABLE "SaleRefundRequest"
ADD CONSTRAINT "SaleRefundRequest_amount_check"
CHECK (
    "requestedAmount" > 0
    AND (
        "approvedAmount" IS NULL
        OR (
            "approvedAmount" > 0
            AND "approvedAmount" <= "requestedAmount"
        )
    )
);

ALTER TABLE "SaleRefundRequest"
ADD CONSTRAINT "SaleRefundRequest_reason_check"
CHECK (
    char_length(btrim("reason")) BETWEEN 1 AND 500
);

ALTER TABLE "SaleRefundRequest"
ADD CONSTRAINT "SaleRefundRequest_decision_check"
CHECK (
    (
        "decidedByUserId" IS NULL
        AND "decidedAt" IS NULL
        AND "approvedAmount" IS NULL
    )
    OR (
        "decidedByUserId" IS NOT NULL
        AND "decidedAt" IS NOT NULL
        AND "decidedAt" >= "requestedAt"
    )
);

ALTER TABLE "SaleRefundRequest"
ADD CONSTRAINT "SaleRefundRequest_cancellation_check"
CHECK (
    (
        "status" = 'CANCELLED'
        AND "cancelledByUserId" IS NOT NULL
        AND "cancelledAt" IS NOT NULL
        AND "cancelledAt" >= "requestedAt"
        AND (
            "decidedAt" IS NULL
            OR "cancelledAt" >= "decidedAt"
        )
        AND "cancellationReason" IS NOT NULL
        AND char_length(btrim("cancellationReason"))
            BETWEEN 1 AND 500
    )
    OR (
        "status" <> 'CANCELLED'
        AND "cancelledByUserId" IS NULL
        AND "cancelledAt" IS NULL
        AND "cancellationReason" IS NULL
    )
);

ALTER TABLE "SaleRefundRequest"
ADD CONSTRAINT "SaleRefundRequest_lifecycle_check"
CHECK (
    (
        "status" = 'PENDING'
        AND "decidedByUserId" IS NULL
        AND "approvedAmount" IS NULL
    )
    OR (
        "status" IN ('APPROVED', 'COMPLETED')
        AND "decidedByUserId" IS NOT NULL
        AND "approvedAmount" IS NOT NULL
    )
    OR (
        "status" = 'REJECTED'
        AND "decidedByUserId" IS NOT NULL
        AND "approvedAmount" IS NULL
        AND "decisionNote" IS NOT NULL
        AND char_length(btrim("decisionNote")) > 0
    )
    OR (
        "status" = 'CANCELLED'
        AND (
            (
                "decidedByUserId" IS NULL
                AND "approvedAmount" IS NULL
            )
            OR (
                "decidedByUserId" IS NOT NULL
                AND "approvedAmount" IS NOT NULL
            )
        )
    )
);


-- Financial integrity: completed refunds.

ALTER TABLE "SaleRefund"
ADD CONSTRAINT "SaleRefund_amounts_check"
CHECK (
    "originalSaleTotal" > 0
    AND "previouslyRefundedAmount" >= 0
    AND "refundedAmount" > 0
    AND "cumulativeRefundedAmount" > 0
    AND "cumulativeRefundedAmount" <= "originalSaleTotal"
    AND "remainingSaleAmount" >= 0
    AND (
        "previouslyRefundedAmount"::bigint
        + "refundedAmount"::bigint
        = "cumulativeRefundedAmount"
    )
    AND (
        "originalSaleTotal"
        - "cumulativeRefundedAmount"
        = "remainingSaleAmount"
    )
);

ALTER TABLE "SaleRefund"
ADD CONSTRAINT "SaleRefund_evidence_check"
CHECK (
    char_length(btrim("reason")) BETWEEN 1 AND 500
    AND char_length(btrim("evidenceReference"))
        BETWEEN 1 AND 255
);

ALTER TABLE "SaleRefund"
ADD CONSTRAINT "SaleRefund_timestamp_check"
CHECK (
    "refundedAt" <= "recordedAt"
);


-- Financial integrity: payment allocations.

ALTER TABLE "SaleRefundPayment"
ADD CONSTRAINT "SaleRefundPayment_amount_check"
CHECK (
    "amount" > 0
);

ALTER TABLE "SaleRefundPayment"
ADD CONSTRAINT "SaleRefundPayment_cash_link_check"
CHECK (
    (
        "paymentMethod" = 'CASH'
        AND "cashMovementId" IS NOT NULL
    )
    OR (
        "paymentMethod" <> 'CASH'
        AND "cashMovementId" IS NULL
    )
);

ALTER TABLE "SaleRefundPayment"
ADD CONSTRAINT "SaleRefundPayment_reference_check"
CHECK (
    "paymentMethod" = 'CASH'
    OR (
        "paymentReference" IS NOT NULL
        AND char_length(btrim("paymentReference"))
            BETWEEN 1 AND 255
    )
);


-- Financial integrity: item allocations.

ALTER TABLE "SaleRefundItem"
ADD CONSTRAINT "SaleRefundItem_amount_check"
CHECK (
    "originalUnitPrice" > 0
    AND "refundedAmount" > 0
    AND "refundedAmount" <= "originalUnitPrice"
);

ALTER TABLE "SaleRefundItem"
ADD CONSTRAINT "SaleRefundItem_type_check"
CHECK (
    char_length(btrim("itemType")) > 0
);