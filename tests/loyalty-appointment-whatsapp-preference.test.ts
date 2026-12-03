import assert from "node:assert/strict";
import { test } from "node:test";

import type { Prisma } from "../src/generated/prisma/client";
import {
  resolveBookingWhatsappConsentAt,
  saveAppointmentWhatsappPreference,
} from "../src/lib/loyalty/appointment-whatsapp-preference";

const phone = "+12025550123";
const otherPhone = "+12025550124";
const now = new Date("2026-12-03T20:00:00.000Z");
const savedAt = new Date("2026-12-01T20:00:00.000Z");

type Session = Parameters<typeof saveAppointmentWhatsappPreference>[1];

function memberSession(consentAt?: Date | null) {
  return {
    program: { version: 1 },
    member: {
      id: 1,
      verifiedPhone: phone,
      appointmentWhatsappPreferencePhone:
        consentAt === undefined ? null : phone,
      appointmentWhatsappConsentAt: consentAt ?? null,
      whatsappConsent: true,
    },
  } as Session;
}

test("only a signed-in member booking with the verified number reuses consent", async () => {
  const tx = {} as Prisma.TransactionClient;
  const session = memberSession(savedAt);

  async function resolve(
    bookingSession: Session | null,
    bookingPhone: string | null,
    bookingConsent = false,
    memberChoice?: boolean,
  ) {
    return resolveBookingWhatsappConsentAt(tx, {
      session: bookingSession,
      phone: bookingPhone,
      bookingConsent,
      memberChoice,
      now,
    });
  }

  assert.equal(await resolve(session, phone), savedAt);
  assert.equal(await resolve(session, otherPhone, false, true), null);
  assert.equal(await resolve(null, phone, false, true), null);
  assert.equal(await resolve(null, phone, true), now);
  assert.equal(await resolve(session, null, true, true), null);

  // Permission for Rewards messages alone never grants appointment updates.
  assert.equal(await resolve(memberSession(), phone), null);
  assert.equal(await resolve(memberSession(null), phone, false, true), null);
});

test("the first booking records the choice, and Rewards preferences can turn it off", async () => {
  const session = memberSession();
  const writes: Prisma.LoyaltyMemberUpdateArgs[] = [];
  const auditStates: unknown[] = [];
  const tx = {
    loyaltyMember: {
      update: async (input: Prisma.LoyaltyMemberUpdateArgs) => {
        writes.push(input);
        Object.assign(session.member, input.data);
      },
    },
    loyaltyAuditLog: {
      findUnique: async () => null,
      create: async (input: Prisma.LoyaltyAuditLogCreateArgs) => {
        auditStates.push(input.data.newState);
      },
    },
  } as unknown as Prisma.TransactionClient;

  const input = { session, phone, bookingConsent: false, now };

  assert.equal(
    await resolveBookingWhatsappConsentAt(tx, { ...input, memberChoice: true }),
    now,
  );
  assert.equal(
    await resolveBookingWhatsappConsentAt(tx, {
      ...input,
      memberChoice: undefined,
    }),
    now,
  );
  assert.equal(writes.length, 1);

  await saveAppointmentWhatsappPreference(tx, session, false, now);

  assert.equal(
    await resolveBookingWhatsappConsentAt(tx, {
      ...input,
      memberChoice: undefined,
    }),
    null,
  );
  assert.equal(session.member.whatsappConsent, true);
  assert.deepEqual(
    writes.map(({ data }) => data),
    [
      {
        appointmentWhatsappPreferencePhone: phone,
        appointmentWhatsappConsentAt: now,
      },
      {
        appointmentWhatsappPreferencePhone: phone,
        appointmentWhatsappConsentAt: null,
      },
    ],
  );
  assert.deepEqual(auditStates, [
    { appointmentWhatsappConsent: true, updatedAt: now.toISOString() },
    { appointmentWhatsappConsent: false, updatedAt: now.toISOString() },
  ]);
});
