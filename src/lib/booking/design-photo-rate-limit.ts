import { createHmac } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getLoyaltyRequestIpHash } from "@/lib/loyalty/request-identity";

const PHOTO_UPLOAD_LIMITS = {
  ip: 10,
  phone: 5,
} as const;

type PhotoUploadScope = keyof typeof PHOTO_UPLOAD_LIMITS;

function createPhotoUploadKey(
  scope: PhotoUploadScope,
  identity: string,
): string {
  const secret = process.env.TEFF_LOYALTY_AUTH_SECRET;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("BOOKING_PHOTO_SECRET_NOT_CONFIGURED");
  }

  return createHmac("sha256", secret)
    .update(`teff-booking-photo:v1:${scope}:${identity}`)
    .digest("hex");
}

// Atomically consume one upload attempt.
// PostgreSQL serializes concurrent updates to the same counter.
async function consumePhotoUploadLimit(
  scope: PhotoUploadScope,
  identity: string,
): Promise<boolean> {
  const key = createPhotoUploadKey(scope, identity);
  const maximum = PHOTO_UPLOAD_LIMITS[scope];

  const result = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "BookingPhotoRateLimit" AS counter (
      "key",
      "count",
      "windowStartedAt",
      "expiresAt",
      "updatedAt"
    )
    VALUES (
      ${key},
      1,
      CURRENT_TIMESTAMP AT TIME ZONE 'UTC',
      (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '1 hour',
      CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
    )
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN counter."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
          THEN 1
        ELSE counter."count" + 1
      END,
      "windowStartedAt" = CASE
        WHEN counter."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
          THEN CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
        ELSE counter."windowStartedAt"
      END,
      "expiresAt" = CASE
        WHEN counter."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
          THEN (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '1 hour'
        ELSE counter."expiresAt"
      END,
      "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
    WHERE counter."count" < ${maximum}
       OR counter."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
    RETURNING "count"
  `;

  return result.length === 1;
}

// Remove expired counters in small batches.
async function cleanupExpiredPhotoUploadLimits(): Promise<void> {
  await prisma.$executeRaw`
    WITH expired AS (
      SELECT "key"
      FROM "BookingPhotoRateLimit"
      WHERE "expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
      ORDER BY "expiresAt" ASC
      LIMIT 50
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM "BookingPhotoRateLimit" AS counter
    USING expired
    WHERE counter."key" = expired."key"
  `;
}

export async function checkPhotoUploadIpLimit(
  request: Request,
): Promise<boolean> {
  const ipHash = getLoyaltyRequestIpHash(request);

  const allowed = await consumePhotoUploadLimit("ip", ipHash);

  if (allowed) {
    await cleanupExpiredPhotoUploadLimits().catch(() => {
      console.error("Booking photo counter cleanup failed.");
    });
  }

  return allowed;
}

export async function checkPhotoUploadPhoneLimit(
  normalizedPhone: string,
): Promise<boolean> {
  if (!normalizedPhone.trim()) {
    return false;
  }

  return consumePhotoUploadLimit("phone", normalizedPhone);
}
