import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

async function main() {
  const database = URL.parse(process.env.DATABASE_URL ?? "");

  if (
    database?.protocol !== "postgresql:" ||
    database.hostname !== "127.0.0.1" ||
    database.port !== "5433" ||
    database.username !== "teff_local" ||
    database.pathname !== "/teff_rewards_test" ||
    database.search !== "?sslmode=disable"
  ) {
    throw new Error("Expected the isolated local Rewards test database.");
  }

  const { prisma } = await import("../../../src/lib/prisma");
  const { hashLoyaltySessionToken } =
    await import("../../../src/lib/loyalty/auth-security");
  const { LOYALTY_SESSION_COOKIE_NAME } =
    await import("../../../src/lib/loyalty/constants");

  const endpoint = "http://127.0.0.1:3000/api/loyalty/booking-profile";
  let sessionId: string | undefined;

  try {
    const member = await prisma.loyaltyMember.findFirstOrThrow({
      where: {
        status: "ACTIVE",
        verifiedPhone: { not: null },
        customer: {
          name: { startsWith: "enrollment-test-", mode: "insensitive" },
        },
      },
      orderBy: { id: "desc" },
      select: {
        id: true,
        verifiedPhone: true,
        appointmentWhatsappPreferencePhone: true,
        appointmentWhatsappConsentAt: true,
        customer: { select: { name: true, email: true } },
      },
    });

    const phone = member.verifiedPhone;
    assert.ok(phone);

    const guest = await fetch(endpoint, { redirect: "error" });
    assert.equal(guest.status, 200);
    assert.deepEqual(await guest.json(), { available: true, member: null });

    const token = randomBytes(32).toString("base64url");
    const now = new Date();

    const session = await prisma.loyaltySession.create({
      data: {
        memberId: member.id,
        tokenHash: hashLoyaltySessionToken(token),
        verifiedPhone: phone,
        expiresAt: new Date(now.getTime() + 5 * 60_000),
        lastSeenAt: now,
      },
      select: { id: true },
    });

    sessionId = session.id;
    const headers = { Cookie: `${LOYALTY_SESSION_COOKIE_NAME}=${token}` };

    const signedIn = await fetch(endpoint, { headers, redirect: "error" });
    assert.equal(signedIn.status, 200);
    assert.match(signedIn.headers.get("cache-control") ?? "", /no-store/);
    assert.deepEqual(await signedIn.json(), {
      available: true,
      member: {
        name: member.customer.name,
        phone,
        email: member.customer.email,
        appointmentWhatsappConsent:
          member.appointmentWhatsappPreferencePhone === phone
            ? member.appointmentWhatsappConsentAt !== null
            : null,
      },
    });

    await prisma.loyaltySession.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });

    const revoked = await fetch(endpoint, { headers, redirect: "error" });
    assert.equal(revoked.status, 200);
    assert.deepEqual(await revoked.json(), { available: true, member: null });

    console.log("PASS: guest, authenticated, and revoked booking profiles.");
  } finally {
    try {
      if (sessionId) {
        await prisma.loyaltySession.updateMany({
          where: { id: sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    } finally {
      await prisma.$disconnect();
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
