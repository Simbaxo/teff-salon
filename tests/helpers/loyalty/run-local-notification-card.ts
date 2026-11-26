import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";

import { Prisma, PrismaClient } from "../../../src/generated/prisma/client";

import { PrismaPg } from "@prisma/adapter-pg";

import { createLoyaltyVerification } from "../../../src/lib/loyalty/verification-service";

import { enrollLoyaltyCustomer } from "../../../src/lib/loyalty/enrollment-service";

import { loadLoyaltyCustomerCard } from "../../../src/lib/loyalty/customer-card";

// Strict isolated database protection.

assert.equal(process.env.NODE_ENV, "test");

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString);

const url = new URL(connectionString);

assert.equal(url.protocol, "postgresql:");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "5433");
assert.equal(url.pathname, "/teff_rewards_history_test");
assert.equal(url.username, "teff_local");
assert.equal(url.search, "?sslmode=disable");

// The OTP secret is local to this process.
// Session hashing does not depend on it.

process.env.TEFF_LOYALTY_AUTH_SECRET = randomBytes(32).toString("hex");

process.env.TEFF_LOYALTY_DELIVERY_MODE = "disabled";

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString,
  }),
});

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 5000,
  timeout: 30000,
};

async function createUniquePhone() {
  for (let attempt = 0; attempt < 30; attempt++) {
    const phone = `+1202555${randomInt(1000, 10000)}`;

    const customer = await prisma.customer.findUnique({
      where: { phone },
    });

    const member = await prisma.loyaltyMember.findUnique({
      where: { verifiedPhone: phone },
    });

    const verification = await prisma.loyaltyVerification.findFirst({
      where: { phone },
    });

    if (!customer && !member && !verification) {
      return phone;
    }
  }

  throw new Error("Could not generate test phone.");
}

async function main() {
  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  assert.equal(identity[0].database, "teff_rewards_history_test");

  const program = await prisma.loyaltyProgram.findUniqueOrThrow({
    where: { id: 1 },
  });

  assert.equal(program.status, "ACTIVE");
  assert.equal(program.whatsappNotificationsEnabled, false);

  // Temporarily enable digital notifications
  // within the isolated test database.

  const originalDigitalSetting = program.digitalNotificationsEnabled;

  try {
    await prisma.loyaltyProgram.update({
      where: { id: 1 },
      data: {
        digitalNotificationsEnabled: true,
      },
    });

    const phone = await createUniquePhone();

    const challenge = await prisma.$transaction(
      (tx) =>
        createLoyaltyVerification(tx, {
          phone,
          now: new Date(),
        }),
      transactionOptions,
    );

    assert.ok(challenge.success);

    const enrollment = await prisma.$transaction(
      (tx) =>
        enrollLoyaltyCustomer(tx, {
          challengeId: challenge.data.challengeId,

          phone,
          code: challenge.data.code,

          name: `Valentina notification-test-${randomUUID()}`,

          acceptedTerms: true,
          acceptedPrivacyPolicy: true,
          whatsappConsent: false,

          termsVersion: "local-test-v1",
          privacyPolicyVersion: "local-test-v1",

          now: new Date(),
        }),
      transactionOptions,
    );

    assert.ok(enrollment.success);

    const { memberId, sessionToken } = enrollment.data;

    const welcome = await prisma.loyaltyNotification.findFirstOrThrow({
      where: {
        memberId,
        type: "WELCOME",
        channel: "DIGITAL_CARD",
      },
    });

    assert.equal(welcome.status, "DELIVERED");
    assert.equal(welcome.readAt, null);

    console.log("PASS: Real enrollment welcome notification created.");

    // Additional synthetic inbox fixture.
    // Does not grant any actual financial benefit.

    const now = new Date();

    await prisma.loyaltyNotification.create({
      data: {
        memberId,

        type: "WELCOME",
        channel: "DIGITAL_CARD",
        status: "DELIVERED",

        title: "Descubre tus beneficios 💚",

        message:
          "Consulta tu tarjeta digital y reserva tu próxima visita a TEFF.",

        actionUrl: "https://teffbeauty.com/book",

        idempotencyKey: `local-notification-fixture:${randomUUID()}`,

        scheduledFor: now,
        sentAt: now,
        deliveredAt: now,
      },
    });

    const card = await prisma.$transaction(
      (tx) => loadLoyaltyCustomerCard(tx, sessionToken, new Date()),
      transactionOptions,
    );

    assert.ok(card);

    assert.equal(card.notifications.unreadCount, 2);

    const whatsappCount = await prisma.loyaltyNotification.count({
      where: {
        memberId,
        channel: "WHATSAPP",
      },
    });

    assert.equal(whatsappCount, 0);

    console.log("PASS: Two unread digital notifications.");

    console.log("PASS: No WhatsApp notifications created.");

    console.log("\nBrowser verification:");
    console.log("URL: http://localhost:3103/rewards");
    console.log(`Member ID: ${memberId}`);
    console.log("Cookie: teff_rewards_session");
    console.log(`Value: ${sessionToken}`);

    console.log("\nKeep the session token private.");
  } finally {
    await prisma.loyaltyProgram.update({
      where: { id: 1 },
      data: {
        digitalNotificationsEnabled: originalDigitalSetting,
      },
    });

    console.log("Original notification setting restored.");
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
