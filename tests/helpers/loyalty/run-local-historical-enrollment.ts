import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { PrismaClient, Prisma } from "../../../src/generated/prisma/client";

import { PrismaPg } from "@prisma/adapter-pg";

import { createLoyaltyVerification } from "../../../src/lib/loyalty/verification-service";

import {
  deliverLoyaltyVerification,
  registerLocalLoyaltyDeliveryHandler,
  clearLocalLoyaltyDeliveryHandler,
} from "../../../src/lib/loyalty/verification-delivery";

import { enrollLoyaltyCustomer } from "../../../src/lib/loyalty/enrollment-service";

// Strict isolated database protection.

assert.equal(process.env.NODE_ENV, "test");

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString);

const databaseUrl = new URL(connectionString);

assert.equal(databaseUrl.protocol, "postgresql:");
assert.equal(databaseUrl.hostname, "127.0.0.1");
assert.equal(databaseUrl.port, "5433");
assert.equal(databaseUrl.pathname, "/teff_rewards_history_test");
assert.equal(databaseUrl.username, "teff_local");
assert.equal(databaseUrl.search, "?sslmode=disable");

process.env.TEFF_LOYALTY_AUTH_SECRET = randomBytes(32).toString("hex");

process.env.TEFF_LOYALTY_DELIVERY_MODE = "local-test";

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString,
  }),
});

const deliveredCodes = new Map<string, string>();

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

  maxWait: 5000,
  timeout: 30000,
};

async function main() {
  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  assert.equal(identity[0].database, "teff_rewards_history_test");

  const program = await prisma.loyaltyProgram.findUniqueOrThrow({
    where: {
      id: 1,
    },
  });

  assert.equal(program.status, "ACTIVE");
  assert.equal(program.version, 7);

  const customer = await prisma.customer.findUniqueOrThrow({
    where: {
      id: 1,
    },
  });

  assert.ok(customer.name.startsWith("rewards-test-"));

  assert.equal(customer.phone, "+12025552628");

  const phone = customer.phone;

  const existingMembership = await prisma.loyaltyMember.findUnique({
    where: {
      customerId: customer.id,
    },
  });

  assert.equal(
    existingMembership,
    null,
    "Customer already enrolled. Do not rerun.",
  );

  const credit = await prisma.loyaltyHistoricalCredit.findUniqueOrThrow({
    where: {
      id: 4,
    },
  });

  assert.equal(credit.importId, 2);
  assert.equal(credit.customerId, customer.id);
  assert.equal(credit.saleId, 1);
  assert.equal(credit.status, "PENDING");
  assert.equal(credit.qualifyingAmount, 100000);

  registerLocalLoyaltyDeliveryHandler(async (input) => {
    deliveredCodes.set(input.challengeId, input.code);
  });

  // Create a real verification challenge.

  const challenge = await prisma.$transaction(
    (tx) =>
      createLoyaltyVerification(tx, {
        phone,
        now: new Date(),
      }),
    transactionOptions,
  );

  if (!challenge.success) {
    throw new Error(`Verification failed: ${challenge.reason}`);
  }

  // Simulate delivery without WhatsApp.

  const delivery = await deliverLoyaltyVerification(challenge.data);

  assert.equal(delivery.delivered, true);

  const code = deliveredCodes.get(challenge.data.challengeId);

  assert.ok(code);

  // Use the actual enrollment service.

  const enrollment = await prisma.$transaction(
    (tx) =>
      enrollLoyaltyCustomer(tx, {
        challengeId: challenge.data.challengeId,

        phone,
        code,

        name: customer.name,

        acceptedTerms: true,
        acceptedPrivacyPolicy: true,
        whatsappConsent: false,

        termsVersion: "local-test-v1",
        privacyPolicyVersion: "local-test-v1",

        now: new Date(),
      }),
    transactionOptions,
  );

  if (!enrollment.success) {
    throw new Error(`Enrollment failed: ${enrollment.reason}`);
  }

  assert.equal(enrollment.data.customerId, customer.id);

  assert.equal(enrollment.data.welcomeRewardIssued, false);

  const member = await prisma.loyaltyMember.findUniqueOrThrow({
    where: {
      id: enrollment.data.memberId,
    },
  });

  const appliedCredit = await prisma.loyaltyHistoricalCredit.findUniqueOrThrow({
    where: {
      id: credit.id,
    },
  });

  const stamps = await prisma.loyaltyStamp.findMany({
    where: {
      memberId: member.id,
    },
  });

  const rewards = await prisma.loyaltyReward.count({
    where: {
      memberId: member.id,
    },
  });

  assert.equal(appliedCredit.status, "APPLIED");
  assert.equal(appliedCredit.memberId, member.id);

  assert.equal(stamps.length, 1);
  assert.equal(stamps[0].source, "HISTORICAL_IMPORT");
  assert.equal(stamps[0].status, "AVAILABLE");
  assert.equal(stamps[0].saleId, 1);

  assert.equal(appliedCredit.stampId, stamps[0].id);

  assert.ok(appliedCredit.qualifyingVisitId);

  assert.equal(rewards, 0);

  console.log("\nPASS: Verified customer enrollment.");
  console.log("PASS: Historical credit applied.");
  console.log("PASS: One historical stamp issued.");
  console.log("PASS: No welcome reward issued.");

  console.table({
    customerId: customer.id,
    memberId: member.id,
    historicalCreditId: appliedCredit.id,
    creditStatus: appliedCredit.status,
    stampId: stamps[0].id,
    stampSource: stamps[0].source,
    historicalVisitDate: stamps[0].visitDate,
    availableStamps: 1,
    rewards: rewards,
  });
}

main()
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Historical enrollment failed.",
    );

    process.exitCode = 1;
  })
  .finally(async () => {
    clearLocalLoyaltyDeliveryHandler();
    deliveredCodes.clear();

    await prisma.$disconnect();
  });
