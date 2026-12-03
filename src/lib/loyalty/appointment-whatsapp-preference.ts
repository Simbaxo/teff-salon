import { randomUUID } from "node:crypto";

import type { LoyaltyMember, Prisma } from "@/generated/prisma/client";
import { appendLoyaltyAudit } from "./audit-repository";
import type { loadLoyaltyCustomerSession } from "./session-service";

type RewardsSession = NonNullable<
  Awaited<ReturnType<typeof loadLoyaltyCustomerSession>>
>;

export function getAppointmentWhatsappPreference(
  member: Pick<
    LoyaltyMember,
    | "verifiedPhone"
    | "appointmentWhatsappPreferencePhone"
    | "appointmentWhatsappConsentAt"
  >,
): boolean | null {
  if (
    !member.verifiedPhone ||
    member.appointmentWhatsappPreferencePhone !== member.verifiedPhone
  ) {
    return null;
  }

  return member.appointmentWhatsappConsentAt !== null;
}

// The caller loads and locks the active Rewards session in this transaction.
export async function saveAppointmentWhatsappPreference(
  tx: Prisma.TransactionClient,
  session: RewardsSession,
  enabled: boolean,
  now: Date,
) {
  const { member, program } = session;
  const previous = getAppointmentWhatsappPreference(member);

  if (!member.verifiedPhone || previous === enabled) return;

  await tx.loyaltyMember.update({
    where: { id: member.id },
    data: {
      appointmentWhatsappPreferencePhone: member.verifiedPhone,
      appointmentWhatsappConsentAt: enabled ? now : null,
    },
  });

  await appendLoyaltyAudit(tx, {
    memberId: member.id,
    actorUserId: null,
    action: "CONSENT_UPDATED",
    entityType: "LoyaltyMember",
    entityId: member.id,
    description: "Preferencia de avisos de citas por WhatsApp actualizada.",
    previousState: { appointmentWhatsappConsent: previous },
    newState: {
      appointmentWhatsappConsent: enabled,
      updatedAt: now.toISOString(),
    },
    programVersion: program.version,
    idempotencyKey: `loyalty-audit:appointment-consent:${member.id}:${randomUUID()}`,
  });
}

export async function resolveBookingWhatsappConsentAt(
  tx: Prisma.TransactionClient,
  input: {
    session: RewardsSession | null;
    phone: string | null;
    bookingConsent: unknown;
    memberChoice: unknown;
    now: Date;
  },
): Promise<Date | null> {
  const { session, phone, bookingConsent, memberChoice, now } = input;

  // Only an active session and its verified phone may reuse or save a choice.
  if (phone && session?.member.verifiedPhone === phone) {
    const saved = getAppointmentWhatsappPreference(session.member);

    if (saved === true) {
      return session.member.appointmentWhatsappConsentAt;
    }

    if (saved === null && typeof memberChoice === "boolean") {
      await saveAppointmentWhatsappPreference(tx, session, memberChoice, now);
      return memberChoice ? now : null;
    }
  }

  return phone && bookingConsent === true ? now : null;
}
