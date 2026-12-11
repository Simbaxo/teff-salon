-- CreateEnum
CREATE TYPE "LoyaltyWalletProvider" AS ENUM ('APPLE', 'GOOGLE');

-- CreateEnum
CREATE TYPE "LoyaltyWalletPassStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "LoyaltyWalletSyncStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "LoyaltyWalletPass" (
    "id" TEXT NOT NULL,
    "memberId" INTEGER NOT NULL,
    "provider" "LoyaltyWalletProvider" NOT NULL,
    "status" "LoyaltyWalletPassStatus" NOT NULL DEFAULT 'ACTIVE',
    "externalId" TEXT,
    "authenticationTokenHash" TEXT,
    "authenticationTokenVersion" INTEGER NOT NULL DEFAULT 1,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "syncedRevision" INTEGER NOT NULL DEFAULT 0,
    "lastSyncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "suspendedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyWalletPass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyWalletAppleDevice" (
    "id" TEXT NOT NULL,
    "deviceLibraryIdentifier" TEXT NOT NULL,
    "pushToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyWalletAppleDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyWalletAppleRegistration" (
    "deviceId" TEXT NOT NULL,
    "passId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyWalletAppleRegistration_pkey" PRIMARY KEY ("deviceId","passId")
);

-- CreateTable
CREATE TABLE "LoyaltyWalletSyncJob" (
    "id" TEXT NOT NULL,
    "passId" TEXT NOT NULL,
    "status" "LoyaltyWalletSyncStatus" NOT NULL DEFAULT 'PENDING',
    "targetRevision" INTEGER NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "lockToken" TEXT,
    "lastError" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyWalletSyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyWalletPass_externalId_key" ON "LoyaltyWalletPass"("externalId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyWalletPass_authenticationTokenHash_key" ON "LoyaltyWalletPass"("authenticationTokenHash");

-- CreateIndex
CREATE INDEX "LoyaltyWalletPass_provider_status_idx" ON "LoyaltyWalletPass"("provider", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyWalletPass_memberId_provider_key" ON "LoyaltyWalletPass"("memberId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyWalletAppleDevice_deviceLibraryIdentifier_key" ON "LoyaltyWalletAppleDevice"("deviceLibraryIdentifier");

-- CreateIndex
CREATE INDEX "LoyaltyWalletAppleRegistration_passId_idx" ON "LoyaltyWalletAppleRegistration"("passId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyWalletSyncJob_passId_key" ON "LoyaltyWalletSyncJob"("passId");

-- CreateIndex
CREATE INDEX "LoyaltyWalletSyncJob_status_nextAttemptAt_idx" ON "LoyaltyWalletSyncJob"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "LoyaltyWalletSyncJob_status_lockedAt_idx" ON "LoyaltyWalletSyncJob"("status", "lockedAt");

-- AddForeignKey
ALTER TABLE "LoyaltyWalletPass" ADD CONSTRAINT "LoyaltyWalletPass_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "LoyaltyMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyWalletAppleRegistration" ADD CONSTRAINT "LoyaltyWalletAppleRegistration_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "LoyaltyWalletAppleDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyWalletAppleRegistration" ADD CONSTRAINT "LoyaltyWalletAppleRegistration_passId_fkey" FOREIGN KEY ("passId") REFERENCES "LoyaltyWalletPass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyWalletSyncJob" ADD CONSTRAINT "LoyaltyWalletSyncJob_passId_fkey" FOREIGN KEY ("passId") REFERENCES "LoyaltyWalletPass"("id") ON DELETE CASCADE ON UPDATE CASCADE;
