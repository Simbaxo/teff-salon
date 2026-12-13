import type { Prisma } from "@/generated/prisma/client";
import { lockLoyaltyMember } from "./locks";
import { isLoyaltyAuthEnabled } from "./auth-enabled";
import { LOYALTY_PROGRAM_ID } from "./constants";
import { normalizeLoyaltyPhone } from "./identity-lock";
import type {
  LoyaltyMemberRecord,
  LoyaltyFailureReason,
  LoyaltyResult,
} from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type LoyaltyMemberIdentity = {
  customerId: number;
  customerPhone: string;
  member: LoyaltyMemberRecord;
};

function reject(
  reason: LoyaltyFailureReason,
  message: string,
): LoyaltyResult<LoyaltyMemberIdentity> {
  return {
    success: false,
    reason,
    message,
  };
}

function isValidId(value: number): boolean {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

function isValidTimestamp(value: Date | null): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Load an existing verified loyalty membership.
//
// The caller must acquire the program lock first.
//
// This repository is intended for existing customer
// operations, not initial enrollment or phone changes.
export async function loadLoyaltyMemberByCustomerId(
  tx: Prisma.TransactionClient,
  customerId: number,
  now: Date = new Date(),
): Promise<LoyaltyResult<LoyaltyMemberIdentity>> {
  if (!isValidId(customerId) || !isValidTimestamp(now)) {
    return reject(
      "CUSTOMER_NOT_ELIGIBLE",
      "La información del cliente no es válida.",
    );
  }

  // Resolve the membership identifier before locking.
  const existingMember = await tx.loyaltyMember.findUnique({
    where: {
      customerId,
    },
    select: {
      id: true,
    },
  });

  if (!existingMember) {
    return reject(
      "MEMBER_NOT_FOUND",
      "El cliente no tiene una membresía TEFF Rewards.",
    );
  }

  // Serialize protected operations for this membership.
  await lockLoyaltyMember(tx, existingMember.id);

  // Reload the membership and customer identity
  // inside the protected transaction.
  const record = await tx.loyaltyMember.findUnique({
    where: {
      id: existingMember.id,
    },
    include: {
      customer: {
        select: {
          id: true,
          phone: true,
        },
      },
    },
  });

  if (!record) {
    return reject(
      "MEMBER_NOT_FOUND",
      "No se encontró la membresía del cliente.",
    );
  }

  return validateLoyaltyMemberIdentity(record, customerId, now);
}

function validateLoyaltyMemberIdentity(
  record: LoyaltyMemberRecord & {
    customer: {
      id: number;
      phone: string | null;
    };
  },
  customerId: number,
  now: Date,
): LoyaltyResult<LoyaltyMemberIdentity> {
  const { customer, ...member } = record;

  if (member.customerId !== customerId || customer.id !== customerId) {
    return reject(
      "REQUIRES_OWNER_REVIEW",
      "La identidad del cliente requiere revisión.",
    );
  }

  if (member.status !== "ACTIVE") {
    return reject("MEMBER_SUSPENDED", "La membresía no está activa.");
  }

  // Exclude anonymous customers and shared walk-in
  // customer records without an identifiable phone.
  if (!customer.phone) {
    return reject(
      "CUSTOMER_NOT_ELIGIBLE",
      "El cliente no tiene un celular registrado.",
    );
  }

  const customerPhone = normalizeLoyaltyPhone(customer.phone);

  if (!customerPhone || customer.phone !== customerPhone) {
    return reject(
      "REQUIRES_OWNER_REVIEW",
      "El celular registrado del cliente requiere revisión.",
    );
  }

  if (
    !member.verifiedPhone ||
    !isValidTimestamp(member.phoneVerifiedAt) ||
    member.phoneVerifiedAt > now
  ) {
    return reject(
      "PHONE_NOT_VERIFIED",
      "El cliente debe verificar su celular.",
    );
  }

  const verifiedPhone = normalizeLoyaltyPhone(member.verifiedPhone);

  if (
    !verifiedPhone ||
    member.verifiedPhone !== verifiedPhone ||
    customerPhone !== verifiedPhone
  ) {
    return reject(
      "REQUIRES_OWNER_REVIEW",
      "El celular verificado no coincide con el cliente registrado.",
    );
  }

  // Validate membership registration.
  if (!isValidTimestamp(member.enrolledAt) || member.enrolledAt > now) {
    return reject(
      "CUSTOMER_NOT_ELIGIBLE",
      "La fecha de inscripción no es válida.",
    );
  }

  // Required consent is independent of optional
  // WhatsApp communication consent.
  if (
    !isValidTimestamp(member.termsAcceptedAt) ||
    member.termsAcceptedAt > now ||
    !member.termsVersion?.trim() ||
    !isValidTimestamp(member.privacyPolicyAcceptedAt) ||
    member.privacyPolicyAcceptedAt > now ||
    !member.privacyPolicyVersion?.trim()
  ) {
    return reject(
      "CONSENT_REQUIRED",
      "El cliente debe aceptar los términos y la política de privacidad.",
    );
  }

  return {
    success: true,
    data: {
      customerId,
      customerPhone,
      member,
    },
  };
}

// Read-only membership badges for authenticated staff.
export async function getActiveRewardsCustomerIds(
  db: Pick<Prisma.TransactionClient, "loyaltyProgram" | "loyaltyMember">,
  customerIds: number[],
): Promise<Set<number>> {
  const activeIds = new Set<number>();

  if (!isLoyaltyAuthEnabled()) {
    return activeIds;
  }

  const ids = [...new Set(customerIds.filter(isValidId))];

  if (ids.length === 0) {
    return activeIds;
  }

  const program = await db.loyaltyProgram.findUnique({
    where: { id: LOYALTY_PROGRAM_ID },
    select: { status: true },
  });

  if (program?.status !== "ACTIVE") {
    return activeIds;
  }

  const memberships = await db.loyaltyMember.findMany({
    where: {
      customerId: { in: ids },
      status: "ACTIVE",
    },
    include: {
      customer: {
        select: {
          id: true,
          phone: true,
        },
      },
    },
  });

  const now = new Date();

  for (const record of memberships) {
    const result = validateLoyaltyMemberIdentity(
      record,
      record.customerId,
      now,
    );

    if (result.success) {
      activeIds.add(record.customerId);
    }
  }

  return activeIds;
}
