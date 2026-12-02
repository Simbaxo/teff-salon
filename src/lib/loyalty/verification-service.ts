import { randomUUID } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";

import { LOYALTY_AUTH_LIMITS } from "./constants";

import {
  generateLoyaltyVerificationCode,
  hashLoyaltyVerificationCode,
  matchesLoyaltyVerificationCode,
  getLoyaltyVerificationExpiration,
  isValidLoyaltyVerificationCode,
} from "./auth-security";

import {
  normalizeLoyaltyPhone,
  lockLoyaltyPhoneIdentity,
} from "./identity-lock";

import { loadLoyaltyProgram } from "./program-repository";

const ONE_HOUR_MS = 3_600_000;
const ONE_DAY_MS = 86_400_000;

type VerificationFailure = {
  success: false;
  reason: string;
  message: string;
  retryAfterSeconds?: number;
};

type VerificationSuccess<T> = {
  success: true;
  data: T;
};

type VerificationResult<T> = VerificationSuccess<T> | VerificationFailure;

type CreatedVerification = {
  challengeId: string;
  phone: string;
  code: string;
  expiresAt: Date;
};

type VerifiedChallenge = {
  challengeId: string;
  phone: string;
  verifiedAt: Date;
  expiresAt: Date;
};

function reject(
  reason: string,
  message: string,
  retryAfterSeconds?: number,
): VerificationFailure {
  return {
    success: false,
    reason,
    message,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  };
}

function assertValidTimestamp(now: Date): void {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_AUTH_TIMESTAMP");
  }
}

// Create a new verification challenge.
//
// The caller must use an existing database transaction.
// The verification code is returned only to the trusted
// server-side delivery service, never to the browser.

export async function createLoyaltyVerification(
  tx: Prisma.TransactionClient,
  input: {
    phone: string;
    now: Date;
    requestIpHash?: string;
  },
): Promise<VerificationResult<CreatedVerification>> {
  const { now } = input;

  assertValidTimestamp(now);

  const phone = normalizeLoyaltyPhone(input.phone);

  if (!phone) {
    return reject("INVALID_PHONE", "Ingresa un número de celular válido.");
  }

  const programResult = await loadLoyaltyProgram(tx, "SHARED");

  if (!programResult.success || programResult.data.status === "DRAFT") {
    return reject(
      "PROGRAM_INACTIVE",
      "TEFF Rewards no está disponible actualmente.",
    );
  }

  // Serialize verification requests for this phone.

  const requestIpHash = input.requestIpHash ?? null;

  if (
    (requestIpHash !== null && !/^[a-f0-9]{64}$/.test(requestIpHash)) ||
    (process.env.NODE_ENV === "production" && requestIpHash === null)
  ) {
    throw new Error("LOYALTY_INVALID_REQUEST_IDENTITY");
  }

  // Serialize OTP budget checks across all phone numbers.
  // Acquire this lock before the individual phone lock.
  await tx.$queryRaw`
  SELECT pg_advisory_xact_lock(
    hashtext('teff-loyalty-otp-budget'),
    1
  )::text
`;

  await lockLoyaltyPhoneIdentity(tx, phone);

  // Count all challenges, including failed deliveries.
  const dailyCount = await tx.loyaltyVerification.count({
    where: {
      createdAt: {
        gt: new Date(now.getTime() - ONE_DAY_MS),
      },
    },
  });

  if (dailyCount >= LOYALTY_AUTH_LIMITS.maximumRequestsPerDay) {
    return reject(
      "VERIFICATION_DAILY_LIMIT",
      "El servicio de verificación alcanzó su límite temporal. Intenta más tarde.",
    );
  }

  if (requestIpHash !== null) {
    const ipHourlyCount = await tx.loyaltyVerification.count({
      where: {
        requestIpHash,
        createdAt: {
          gt: new Date(now.getTime() - ONE_HOUR_MS),
        },
      },
    });

    if (ipHourlyCount >= LOYALTY_AUTH_LIMITS.maximumRequestsPerIpPerHour) {
      return reject(
        "VERIFICATION_IP_RATE_LIMIT",
        "Has solicitado demasiados códigos. Intenta más tarde.",
      );
    }
  }

  const latest = await tx.loyaltyVerification.findFirst({
    where: { phone },
    orderBy: { createdAt: "desc" },
    select: {
      createdAt: true,
    },
  });

  if (latest) {
    const elapsedSeconds = Math.floor(
      (now.getTime() - latest.createdAt.getTime()) / 1000,
    );

    const remainingSeconds =
      LOYALTY_AUTH_LIMITS.minimumResendIntervalSeconds - elapsedSeconds;

    if (remainingSeconds > 0) {
      return reject(
        "RESEND_TOO_SOON",
        "Espera antes de solicitar otro código.",
        remainingSeconds,
      );
    }
  }

  // Count all recent challenges, regardless of status.
  // Resending does not bypass the hourly request limit.

  const hourlyCount = await tx.loyaltyVerification.count({
    where: {
      phone,
      createdAt: {
        gt: new Date(now.getTime() - ONE_HOUR_MS),
      },
    },
  });

  if (hourlyCount >= LOYALTY_AUTH_LIMITS.maximumRequestsPerPhonePerHour) {
    return reject(
      "VERIFICATION_RATE_LIMIT",
      "Has solicitado demasiados códigos. Intenta más tarde.",
    );
  }

  // Invalidate previous unconsumed challenges.
  // A newly requested code replaces the previous one.

  await tx.loyaltyVerification.updateMany({
    where: {
      phone,
      consumedAt: null,
      status: {
        in: ["PENDING", "VERIFIED"],
      },
    },
    data: {
      status: "CANCELLED",
      cancelledAt: now,
    },
  });

  const challengeId = randomUUID();

  const code = generateLoyaltyVerificationCode();

  const expiresAt = getLoyaltyVerificationExpiration(now);

  const codeHash = hashLoyaltyVerificationCode(challengeId, phone, code);

  await tx.loyaltyVerification.create({
    data: {
      id: challengeId,
      phone,
      requestIpHash,
      codeHash,
      status: "PENDING",
      attempts: 0,
      maxAttempts: LOYALTY_AUTH_LIMITS.maximumVerificationAttempts,
      expiresAt,
      createdAt: now,
    },
  });

  return {
    success: true,
    data: {
      challengeId,
      phone,
      code,
      expiresAt,
    },
  };
}

// Validate a submitted verification code.
//
// Incorrect attempts return a normal failure result
// so that the surrounding transaction can commit
// the updated attempt counter.

export async function verifyLoyaltyVerification(
  tx: Prisma.TransactionClient,
  input: {
    challengeId: string;
    phone: string;
    code: unknown;
    now: Date;
  },
): Promise<VerificationResult<VerifiedChallenge>> {
  const { challengeId, code, now } = input;

  assertValidTimestamp(now);

  const phone = normalizeLoyaltyPhone(input.phone);

  if (
    !phone ||
    typeof challengeId !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(challengeId)
  ) {
    return reject(
      "INVALID_VERIFICATION",
      "El código de verificación no es válido.",
    );
  }

  const programResult = await loadLoyaltyProgram(tx, "SHARED");

  if (!programResult.success || programResult.data.status === "DRAFT") {
    return reject(
      "PROGRAM_INACTIVE",
      "TEFF Rewards no está disponible actualmente.",
    );
  }

  await lockLoyaltyPhoneIdentity(tx, phone);

  const challenge = await tx.loyaltyVerification.findUnique({
    where: { id: challengeId },
  });

  if (
    !challenge ||
    challenge.phone !== phone ||
    challenge.consumedAt !== null ||
    challenge.status !== "PENDING"
  ) {
    return reject(
      "INVALID_VERIFICATION",
      "Solicita un nuevo código de verificación.",
    );
  }

  if (challenge.expiresAt <= now) {
    await tx.loyaltyVerification.update({
      where: { id: challenge.id },
      data: {
        status: "EXPIRED",
      },
    });

    return reject(
      "VERIFICATION_EXPIRED",
      "El código ha vencido. Solicita uno nuevo.",
    );
  }

  if (
    challenge.maxAttempts !== LOYALTY_AUTH_LIMITS.maximumVerificationAttempts ||
    challenge.attempts >= challenge.maxAttempts
  ) {
    await tx.loyaltyVerification.update({
      where: { id: challenge.id },
      data: {
        status: "LOCKED",
      },
    });

    return reject(
      "VERIFICATION_LOCKED",
      "Has alcanzado el límite de intentos.",
    );
  }

  const attempts = challenge.attempts + 1;

  const matches =
    isValidLoyaltyVerificationCode(code) &&
    matchesLoyaltyVerificationCode(
      challenge.id,
      phone,
      code,
      challenge.codeHash,
    );

  if (!matches) {
    const locked = attempts >= challenge.maxAttempts;

    await tx.loyaltyVerification.update({
      where: { id: challenge.id },
      data: {
        attempts,
        status: locked ? "LOCKED" : "PENDING",
      },
    });

    return reject(
      locked ? "VERIFICATION_LOCKED" : "INVALID_VERIFICATION_CODE",
      locked
        ? "Has alcanzado el límite de intentos."
        : "El código ingresado es incorrecto.",
    );
  }

  await tx.loyaltyVerification.update({
    where: { id: challenge.id },
    data: {
      attempts,
      status: "VERIFIED",
      verifiedAt: now,
    },
  });

  return {
    success: true,
    data: {
      challengeId: challenge.id,
      phone,
      verifiedAt: now,
      expiresAt: challenge.expiresAt,
    },
  };
}
