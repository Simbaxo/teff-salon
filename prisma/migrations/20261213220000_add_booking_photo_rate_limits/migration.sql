CREATE TABLE "BookingPhotoRateLimit" (
    "key" VARCHAR(64) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingPhotoRateLimit_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "BookingPhotoRateLimit_expiresAt_idx"
ON "BookingPhotoRateLimit"("expiresAt");