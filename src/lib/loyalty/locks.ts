import type { Prisma } from "@/generated/prisma/client";

import { LOYALTY_PROGRAM_ID } from "./constants";

const MAX_DATABASE_INTEGER = 2_147_483_647;

function assertValidMemberId(memberId: number): void {
  if (
    !Number.isSafeInteger(memberId) ||
    memberId <= 0 ||
    memberId > MAX_DATABASE_INTEGER
  ) {
    throw new Error("LOYALTY_INVALID_MEMBER_ID");
  }
}

// Acquire a shared program lock for ordinary loyalty operations.
//
// Multiple customer transactions can hold this lock
// simultaneously, but configuration changes must wait.
//
// Always acquire the program lock before membership locks.
export async function lockLoyaltyProgramForOperation(
  tx: Prisma.TransactionClient,
): Promise<void> {
  await tx.$queryRaw`
    SELECT pg_advisory_xact_lock_shared(
      hashtext('teff-loyalty-program'),
      ${LOYALTY_PROGRAM_ID}::integer
    )::text
  `;
}

// Acquire an exclusive program lock before modifying
// configuration, activation status or launch settings.
//
// Never upgrade a shared lock to an exclusive lock
// inside an existing loyalty transaction.
export async function lockLoyaltyProgramForUpdate(
  tx: Prisma.TransactionClient,
): Promise<void> {
  await tx.$queryRaw`
    SELECT pg_advisory_xact_lock(
      hashtext('teff-loyalty-program'),
      ${LOYALTY_PROGRAM_ID}::integer
    )::text
  `;
}

// Serialize all loyalty mutations for a single membership.
//
// The lock is automatically released when the
// surrounding database transaction commits or rolls back.
export async function lockLoyaltyMember(
  tx: Prisma.TransactionClient,
  memberId: number,
): Promise<void> {
  assertValidMemberId(memberId);

  await tx.$queryRaw`
    SELECT pg_advisory_xact_lock(
      hashtext('teff-loyalty-member'),
      ${memberId}::integer
    )::text
  `;
}

// Validate, deduplicate and sort membership identifiers.
//
// Deterministic ordering prevents deadlocks between
// transactions involving multiple memberships.
export function normalizeLoyaltyMemberLockIds(
  memberIds: readonly number[],
): number[] {
  for (const memberId of memberIds) {
    assertValidMemberId(memberId);
  }

  return [...new Set(memberIds)].sort((first, second) => first - second);
}

// Acquire multiple membership locks in ascending order.
//
// All identifiers are validated before acquiring any lock.
export async function lockLoyaltyMembers(
  tx: Prisma.TransactionClient,
  memberIds: readonly number[],
): Promise<void> {
  const orderedIds = normalizeLoyaltyMemberLockIds(memberIds);

  for (const memberId of orderedIds) {
    await lockLoyaltyMember(tx, memberId);
  }
}
