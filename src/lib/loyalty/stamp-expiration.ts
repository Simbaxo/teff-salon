import type { Prisma } from "@/generated/prisma/client";

import { calculateStampExpiration, isLoyaltyExpired } from "./dates";

import { validateLoyaltyConfig } from "./validate-config";

import { appendLoyaltyAudit } from "./audit-repository";

import type { LoyaltyProgramConfig, LoyaltyMemberRecord } from "./types";

export type LoyaltyStampExpirationInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  now: Date;
};

export type LoyaltyStampExpirationResult = {
  memberId: number;
  expirationAt: Date | null;
  inactivityDeadlineReached: boolean;
  expiredStampIds: number[];
  expiredCount: number;
};

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Expire unused stamps after the membership's
// inactivity deadline.
//
// The caller must already hold the program
// and membership transaction locks.
//
// All stamp changes and audit records must be
// committed or rolled back together.
export async function expireInactiveLoyaltyStamps(
  tx: Prisma.TransactionClient,
  input: LoyaltyStampExpirationInput,
): Promise<LoyaltyStampExpirationResult> {
  const { program, member, now } = input;

  if (!validateLoyaltyConfig(program).valid) {
    throw new Error("LOYALTY_INVALID_PROGRAM_CONFIGURATION");
  }

  if (
    !Number.isSafeInteger(member.id) ||
    member.id <= 0 ||
    member.id > 2_147_483_647
  ) {
    throw new Error("LOYALTY_INVALID_MEMBER_ID");
  }

  if (!isValidDate(now)) {
    throw new Error("LOYALTY_INVALID_EXPIRATION_TIMESTAMP");
  }

  // Reject inconsistent membership activity.
  if (
    member.lastQualifyingVisitAt !== null &&
    (!isValidDate(member.lastQualifyingVisitAt) ||
      member.lastQualifyingVisitAt > now)
  ) {
    throw new Error("LOYALTY_INVALID_LAST_QUALIFYING_VISIT");
  }

  const expirationAt = calculateStampExpiration(
    member.lastQualifyingVisitAt,
    program.stampInactivityDays,
  );

  const result: LoyaltyStampExpirationResult = {
    memberId: member.id,
    expirationAt,
    inactivityDeadlineReached: false,
    expiredStampIds: [],
    expiredCount: 0,
  };

  // A draft program cannot automatically expire
  // historical or manually prepared credits.
  if (program.status === "DRAFT") {
    return result;
  }

  if (expirationAt === null) {
    // An available balance without a qualifying
    // activity timestamp requires investigation.
    const availableCount = await tx.loyaltyStamp.count({
      where: {
        memberId: member.id,
        status: "AVAILABLE",
      },
    });

    if (availableCount > 0) {
      throw new Error("LOYALTY_MISSING_QUALIFYING_ACTIVITY");
    }

    return result;
  }

  // Avoid loading stamps when the inactivity
  // deadline has not been reached.
  if (!isLoyaltyExpired(expirationAt, now)) {
    return result;
  }

  result.inactivityDeadlineReached = true;

  const availableStamps = await tx.loyaltyStamp.findMany({
    where: {
      memberId: member.id,
      status: "AVAILABLE",
    },
    orderBy: {
      id: "asc",
    },
    select: {
      id: true,
      memberId: true,
      rewardId: true,
      earnedAt: true,
      consumedAt: true,
      expiredAt: true,
      reversedAt: true,
      programVersion: true,
    },
  });

  // Validate every candidate before modifying
  // any loyalty records.
  for (const stamp of availableStamps) {
    if (
      stamp.memberId !== member.id ||
      stamp.rewardId !== null ||
      stamp.consumedAt !== null ||
      stamp.expiredAt !== null ||
      stamp.reversedAt !== null ||
      !isValidDate(stamp.earnedAt) ||
      stamp.earnedAt > member.lastQualifyingVisitAt!
    ) {
      throw new Error("LOYALTY_INCONSISTENT_AVAILABLE_STAMP");
    }
  }

  for (const stamp of availableStamps) {
    // Conditional update prevents silently overwriting
    // an unexpected stamp lifecycle transition.
    const updated = await tx.loyaltyStamp.updateMany({
      where: {
        id: stamp.id,
        memberId: member.id,
        status: "AVAILABLE",
        rewardId: null,
        consumedAt: null,
        expiredAt: null,
        reversedAt: null,
      },
      data: {
        status: "EXPIRED",
        expiredAt: expirationAt,
        reason: "INACTIVITY_EXPIRATION",
      },
    });

    if (updated.count !== 1) {
      throw new Error("LOYALTY_STAMP_EXPIRATION_CONFLICT");
    }

    const audit = await appendLoyaltyAudit(tx, {
      memberId: member.id,
      action: "STAMP_EXPIRED",
      actorUserId: null,

      entityType: "LoyaltyStamp",
      entityId: stamp.id,

      description: "Sello vencido por inactividad del cliente.",

      reason: "INACTIVITY_EXPIRATION",

      previousState: {
        status: "AVAILABLE",
      },

      newState: {
        status: "EXPIRED",
        expiredAt: expirationAt.toISOString(),
      },

      metadata: {
        inactivityDays: program.stampInactivityDays,

        lastQualifyingVisitAt: member.lastQualifyingVisitAt!.toISOString(),

        processedAt: now.toISOString(),

        originalProgramVersion: stamp.programVersion,
      },

      programVersion: program.version,

      idempotencyKey: `loyalty-audit:stamp-expired:${stamp.id}`,
    });

    // An already recorded expiration while the
    // stamp was AVAILABLE indicates inconsistent data.
    if (audit.duplicate) {
      throw new Error("LOYALTY_STAMP_EXPIRATION_AUDIT_CONFLICT");
    }

    result.expiredStampIds.push(stamp.id);
  }

  result.expiredCount = result.expiredStampIds.length;

  return result;
}
