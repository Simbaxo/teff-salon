import type {
  Prisma,
  LoyaltyQualifyingVisit,
  LoyaltyAuditAction,
} from "@/generated/prisma/client";

import type { LoyaltyMemberRecord } from "./types";

import { loadLatestLoyaltyQualifyingVisit } from "./qualifying-visit-repository";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyMemberActivityInput = {
  memberId: number;
  now: Date;
};

export type LoyaltyMemberActivityResult = {
  status: "UPDATED" | "UNCHANGED";

  member: LoyaltyMemberRecord;

  previousLastQualifyingVisitAt: Date | null;
  lastQualifyingVisitAt: Date | null;

  latestQualifyingVisit: LoyaltyQualifyingVisit | null;

  activityUpdated: boolean;
};

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function sameTimestamp(first: Date | null, second: Date | null): boolean {
  return (first?.getTime() ?? null) === (second?.getTime() ?? null);
}

// Recalculate membership activity from the
// authoritative qualifying visit ledger.
//
// Required preconditions:
// - Caller holds the program transaction lock.
// - Caller holds the membership transaction lock.
// - Qualifying visit reversals have already
//   been processed within the same transaction.
//
// This service does not independently reverse
// visits, expire stamps or restore rewards.

export async function recalculateLoyaltyMemberActivity(
  tx: Prisma.TransactionClient,
  input: LoyaltyMemberActivityInput,
): Promise<LoyaltyMemberActivityResult> {
  const { memberId, now } = input;

  if (!isValidId(memberId)) {
    throw new Error("LOYALTY_INVALID_ACTIVITY_MEMBER_ID");
  }

  if (!isValidDate(now)) {
    throw new Error("LOYALTY_INVALID_ACTIVITY_TIMESTAMP");
  }

  const member = await tx.loyaltyMember.findUnique({
    where: {
      id: memberId,
    },
  });

  if (!member) {
    throw new Error("LOYALTY_ACTIVITY_MEMBER_NOT_FOUND");
  }

  if (member.id !== memberId || !isValidId(member.customerId)) {
    throw new Error("LOYALTY_ACTIVITY_MEMBER_MISMATCH");
  }

  if (member.status !== "ACTIVE" && member.status !== "SUSPENDED") {
    throw new Error("LOYALTY_INVALID_ACTIVITY_MEMBER_STATUS");
  }

  const previousLastQualifyingVisitAt = member.lastQualifyingVisitAt;

  if (
    previousLastQualifyingVisitAt !== null &&
    (!isValidDate(previousLastQualifyingVisitAt) ||
      previousLastQualifyingVisitAt > now)
  ) {
    throw new Error("LOYALTY_INVALID_LAST_QUALIFYING_VISIT");
  }

  // Use the latest remaining qualifying purchase,
  // including purchases without awarded stamps.

  const latestQualifyingVisit = await loadLatestLoyaltyQualifyingVisit(
    tx,
    memberId,
    now,
  );

  const lastQualifyingVisitAt = latestQualifyingVisit?.visitedAt ?? null;

  // Do not silently clear activity while available
  // stamps remain without supporting visit history.
  //
  // Such records require administrative review.

  if (lastQualifyingVisitAt === null) {
    const availableCount = await tx.loyaltyStamp.count({
      where: {
        memberId,
        status: "AVAILABLE",
      },
    });

    if (availableCount > 0) {
      throw new Error("LOYALTY_MISSING_QUALIFYING_ACTIVITY");
    }
  } else {
    const inconsistentCount = await tx.loyaltyStamp.count({
      where: {
        memberId,
        status: "AVAILABLE",

        earnedAt: {
          gt: lastQualifyingVisitAt,
        },
      },
    });

    if (inconsistentCount > 0) {
      throw new Error("LOYALTY_INCONSISTENT_AVAILABLE_STAMP_ACTIVITY");
    }
  }

  // Repeated recalculation must not create
  // unnecessary membership updates.

  if (sameTimestamp(previousLastQualifyingVisitAt, lastQualifyingVisitAt)) {
    return {
      status: "UNCHANGED",

      member,

      previousLastQualifyingVisitAt,
      lastQualifyingVisitAt,

      latestQualifyingVisit,

      activityUpdated: false,
    };
  }

  // Conditional update prevents overwriting
  // unexpected concurrent membership changes.

  const updated = await tx.loyaltyMember.updateMany({
    where: {
      id: memberId,

      customerId: member.customerId,
      status: member.status,

      lastQualifyingVisitAt: previousLastQualifyingVisitAt,
    },

    data: {
      lastQualifyingVisitAt,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_MEMBER_ACTIVITY_CONFLICT");
  }

  const updatedMember = await tx.loyaltyMember.findUnique({
    where: {
      id: memberId,
    },
  });

  if (!updatedMember) {
    throw new Error("LOYALTY_MEMBER_NOT_FOUND_AFTER_UPDATE");
  }

  if (
    updatedMember.id !== memberId ||
    updatedMember.customerId !== member.customerId ||
    updatedMember.status !== member.status ||
    !sameTimestamp(updatedMember.lastQualifyingVisitAt, lastQualifyingVisitAt)
  ) {
    throw new Error("LOYALTY_MEMBER_ACTIVITY_UPDATE_MISMATCH");
  }

  return {
    status: "UPDATED",

    member: updatedMember,

    previousLastQualifyingVisitAt,
    lastQualifyingVisitAt,

    latestQualifyingVisit,

    activityUpdated: true,
  };
}
// Only expose activity suitable for customers
// and normal reception operations.

const activityLabels: Partial<Record<LoyaltyAuditAction, string>> = {
  MEMBER_ENROLLED: "Inscripción en TEFF Rewards",
  STAMP_EARNED: "Nuevo sello acumulado",
  STAMP_EXPIRED: "Sello vencido",
  STAMP_REVERSED: "Sello ajustado",
  STAMP_RECOVERED: "Sello recuperado",
  REWARD_ISSUED: "Nueva recompensa desbloqueada",
  REWARD_REDEEMED: "Recompensa utilizada",
  REWARD_EXPIRED: "Recompensa vencida",
  REWARD_REVOKED: "Recompensa ajustada",
  REWARD_RESTORED: "Recompensa recuperada",
  REDEMPTION_REVERSED: "Redención corregida",
};

const activityActions = Object.keys(activityLabels) as LoyaltyAuditAction[];

export async function loadLoyaltyMemberActivity(
  tx: Prisma.TransactionClient,
  memberId: number,
  now: Date,
) {
  const activity = await tx.loyaltyAuditLog.findMany({
    where: {
      memberId,

      action: {
        in: activityActions,
      },

      createdAt: {
        lte: now,
      },
    },

    select: {
      id: true,
      action: true,
      createdAt: true,
    },

    orderBy: [{ createdAt: "desc" }, { id: "desc" }],

    take: 15,
  });

  return activity.map((event) => ({
    id: event.id,
    type: event.action,

    title: activityLabels[event.action] ?? "Actividad de TEFF Rewards",

    date: event.createdAt,
  }));
}

export type LoyaltyMemberActivity = Awaited<
  ReturnType<typeof loadLoyaltyMemberActivity>
>;
