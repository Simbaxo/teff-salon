import type { Prisma } from "@/generated/prisma/client";

import {
  generateLoyaltySessionToken,
  hashLoyaltySessionToken,
  getLoyaltySessionExpiration,
} from "./auth-security";

import {
  normalizeLoyaltyPhone,
  lockLoyaltyPhoneIdentity,
} from "./identity-lock";

import { loadLoyaltyProgram } from "./program-repository";

import { loadLoyaltyMemberByCustomerId } from "./member-repository";

import { verifyLoyaltyVerification } from "./verification-service";

import { appendLoyaltyAudit } from "./audit-repository";

type SessionFailure = {
  success: false;
  reason: string;
  message: string;
};

type SessionSuccess = {
  success: true;
  data: {
    memberId: number;
    customerId: number;
    sessionToken: string;
    sessionExpiresAt: Date;
  };
};

function reject(reason: string, message: string): SessionFailure {
  return {
    success: false,
    reason,
    message,
  };
}

// Authenticate an existing Rewards member.
//
// The caller must supply an existing protected
// database transaction.
//
// Staff authentication remains completely separate.

export async function loginLoyaltyMember(
  tx: Prisma.TransactionClient,
  input: {
    phone: string;
    challengeId: string;
    code: string;
    now: Date;
  },
): Promise<SessionSuccess | SessionFailure> {
  const { challengeId, code, now } = input;

  const phone = normalizeLoyaltyPhone(input.phone);

  if (!phone) {
    return reject("INVALID_PHONE", "Ingresa un número de celular válido.");
  }

  const configuration = await loadLoyaltyProgram(tx, "SHARED");

  if (!configuration.success || configuration.data.status === "DRAFT") {
    return reject(
      "PROGRAM_INACTIVE",
      "TEFF Rewards no está disponible actualmente.",
    );
  }

  const program = configuration.data;

  await lockLoyaltyPhoneIdentity(tx, phone);

  // Verify the actual code before revealing
  // membership information.

  const verification = await verifyLoyaltyVerification(tx, {
    challengeId,
    phone,
    code,
    now,
  });

  if (!verification.success) {
    return verification;
  }

  // Consume the challenge exactly once.

  const consumed = await tx.loyaltyVerification.updateMany({
    where: {
      id: challengeId,
      phone,
      status: "VERIFIED",
      consumedAt: null,
      expiresAt: {
        gt: now,
      },
    },
    data: {
      consumedAt: now,
    },
  });

  if (consumed.count !== 1) {
    throw new Error("LOYALTY_VERIFICATION_CONSUMPTION_FAILED");
  }

  const customer = await tx.customer.findUnique({
    where: {
      phone,
    },
    select: {
      id: true,
    },
  });

  if (!customer) {
    return reject(
      "MEMBER_NOT_FOUND",
      "Aún no tienes una membresía TEFF Rewards.",
    );
  }

  const membership = await loadLoyaltyMemberByCustomerId(tx, customer.id, now);

  if (!membership.success) {
    return membership;
  }

  const member = membership.data.member;

  // Associate verification with the member.

  await tx.loyaltyVerification.update({
    where: {
      id: challengeId,
    },
    data: {
      memberId: member.id,
    },
  });

  await tx.loyaltyMember.update({
    where: {
      id: member.id,
    },
    data: {
      phoneVerifiedAt: now,
    },
  });

  // Store verification evidence without storing
  // sensitive authentication information.

  const audit = await appendLoyaltyAudit(tx, {
    memberId: member.id,
    actorUserId: null,
    action: "PHONE_VERIFIED",
    entityType: "LoyaltyMember",
    entityId: member.id,
    description: "Identidad verificada para acceder a TEFF Rewards.",
    newState: {
      identityVerified: true,
      verifiedAt: now.toISOString(),
    },
    programVersion: program.version,
    idempotencyKey: `loyalty-audit:identity-verified:${member.id}:${challengeId}`,
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_LOGIN_AUDIT_CONFLICT");
  }

  const sessionToken = generateLoyaltySessionToken();

  const sessionExpiresAt = getLoyaltySessionExpiration(now);

  await tx.loyaltySession.create({
    data: {
      memberId: member.id,
      tokenHash: hashLoyaltySessionToken(sessionToken),
      verifiedPhone: phone,
      expiresAt: sessionExpiresAt,
      lastSeenAt: now,
    },
  });

  return {
    success: true,
    data: {
      memberId: member.id,
      customerId: customer.id,
      sessionToken,
      sessionExpiresAt,
    },
  };
}

// Authenticate an existing opaque customer session.
//
// Every protected Rewards operation must verify
// the session against current membership identity.

export async function loadLoyaltyCustomerSession(
  tx: Prisma.TransactionClient,
  token: string | null | undefined,
  now: Date = new Date(),
) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return null;
  }

  if (!Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_SESSION_TIMESTAMP");
  }

  const configuration = await loadLoyaltyProgram(tx, "SHARED");

  if (!configuration.success || configuration.data.status === "DRAFT") {
    return null;
  }

  const tokenHash = hashLoyaltySessionToken(token);

  const initialSession = await tx.loyaltySession.findUnique({
    where: {
      tokenHash,
    },
    select: {
      id: true,
      memberId: true,
      verifiedPhone: true,
      revokedAt: true,
      expiresAt: true,
      member: {
        select: {
          customerId: true,
        },
      },
    },
  });

  if (
    !initialSession ||
    initialSession.revokedAt !== null ||
    initialSession.expiresAt <= now
  ) {
    return null;
  }

  // Resolve and lock the current membership.

  const membership = await loadLoyaltyMemberByCustomerId(
    tx,
    initialSession.member.customerId,
    now,
  );

  if (!membership.success) {
    return null;
  }

  // Reload session state after acquiring
  // the membership lock.

  const session = await tx.loyaltySession.findUnique({
    where: {
      id: initialSession.id,
    },
  });

  if (
    !session ||
    session.tokenHash !== tokenHash ||
    session.revokedAt !== null ||
    session.expiresAt <= now ||
    session.memberId !== membership.data.member.id ||
    session.verifiedPhone !== membership.data.customerPhone
  ) {
    return null;
  }

  return {
    sessionId: session.id,
    expiresAt: session.expiresAt,
    program: configuration.data,
    member: membership.data.member,
    customerId: membership.data.customerId,
  };
}

// Revoke a customer session during logout.
// Revocation does not change the membership,
// stamps or available rewards.

export async function revokeLoyaltyCustomerSession(
  tx: Prisma.TransactionClient,
  token: string | null | undefined,
  now: Date = new Date(),
): Promise<boolean> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return false;
  }

  const tokenHash = hashLoyaltySessionToken(token);

  const revoked = await tx.loyaltySession.updateMany({
    where: {
      tokenHash,
      revokedAt: null,
    },
    data: {
      revokedAt: now,
      revocationReason: "CUSTOMER_LOGOUT",
    },
  });

  return revoked.count === 1;
}
