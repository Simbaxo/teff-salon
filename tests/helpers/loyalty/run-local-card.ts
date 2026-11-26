import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";

import { Prisma, PrismaClient } from "../../../src/generated/prisma/client";

import { PrismaPg } from "@prisma/adapter-pg";

import { createLoyaltyVerification } from "../../../src/lib/loyalty/verification-service";

import { enrollLoyaltyCustomer } from "../../../src/lib/loyalty/enrollment-service";

import { loadLoyaltyCustomerCard } from "../../../src/lib/loyalty/customer-card";

import { updateLoyaltyCustomerPreferences } from "../../../src/lib/loyalty/customer-preferences";

import { revokeLoyaltyCustomerSession } from "../../../src/lib/loyalty/session-service";

// Strict local database protection.

assert.equal(process.env.NODE_ENV, "test");

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString);

const url = new URL(connectionString);

assert.equal(url.protocol, "postgresql:");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "5433");
assert.equal(url.pathname, "/teff_rewards_test");
assert.equal(url.username, "teff_local");
assert.equal(url.search, "?sslmode=disable");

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
  timeout: 10000,
};

const marker = `card-test-${randomUUID()}`;

let passed = 0;

function report(name: string) {
  passed++;
  console.log(`PASS ${passed}: ${name}`);
}

function transaction<T>(
  callback: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(callback, transactionOptions);
}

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

async function createMember(firstName: string) {
  const phone = await createUniquePhone();

  const challenge = await transaction((tx) =>
    createLoyaltyVerification(tx, {
      phone,
      now: new Date(),
    }),
  );

  assert.ok(challenge.success);

  // Use the trusted server-side verification result.
  // No external delivery or public API is involved.

  const result = await transaction((tx) =>
    enrollLoyaltyCustomer(tx, {
      challengeId: challenge.data.challengeId,
      phone,
      code: challenge.data.code,

      name: `${firstName} ${marker}`,

      acceptedTerms: true,
      acceptedPrivacyPolicy: true,
      whatsappConsent: false,

      termsVersion: "local-test-v1",
      privacyPolicyVersion: "local-test-v1",

      now: new Date(),
    }),
  );

  assert.ok(result.success);

  return {
    ...result.data,
    phone,
    firstName,
  };
}

function loadCard(token: string | null | undefined, now = new Date()) {
  return transaction((tx) => loadLoyaltyCustomerCard(tx, token, now));
}

function updatePreferences(
  token: string | null | undefined,
  whatsappConsent: boolean,
) {
  return transaction((tx) =>
    updateLoyaltyCustomerPreferences(tx, {
      token,
      whatsappConsent,
      now: new Date(),
    }),
  );
}

async function countConsentEvents(memberId: number) {
  return prisma.loyaltyAuditLog.count({
    where: {
      memberId,
      action: "CONSENT_UPDATED",
    },
  });
}

async function main() {
  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  assert.equal(identity[0].database, "teff_rewards_test");

  console.log("Database: LOCAL PostgreSQL");
  console.log("Neon: NOT USED");
  console.log("WhatsApp: DISABLED");

  const program = await prisma.loyaltyProgram.findUniqueOrThrow({
    where: { id: 1 },
  });

  assert.equal(program.status, "ACTIVE");
  assert.equal(program.welcomeDiscountEnabled, true);
  assert.equal(program.whatsappNotificationsEnabled, false);
  assert.equal(program.digitalNotificationsEnabled, false);

  const memberA = await createMember("Maria");
  const memberB = await createMember("Valentina");

  assert.ok(memberA.welcomeRewardId);
  assert.ok(memberB.welcomeRewardId);

  // Scenario 1: Authenticated card.

  const cardA = await loadCard(memberA.sessionToken);

  assert.ok(cardA);

  assert.equal(cardA.program.status, "ACTIVE");

  assert.equal(cardA.program.name, program.name);

  assert.equal(cardA.preferences.whatsappConsent, false);

  report("Authenticated customer card loaded");

  // Scenario 2: Missing and invalid sessions.

  assert.equal(await loadCard(null), null);
  assert.equal(await loadCard(undefined), null);
  assert.equal(await loadCard("invalid-token"), null);

  const unknownToken = randomBytes(32).toString("base64url");

  assert.equal(await loadCard(unknownToken), null);

  report("Missing and invalid sessions rejected");

  // Scenario 3: Customer identity and welcome reward.

  assert.equal(cardA.customer.firstName, memberA.firstName);

  const welcomeA = cardA.rewards.find(
    (reward) => reward.id === memberA.welcomeRewardId,
  );

  assert.ok(welcomeA);

  assert.equal(welcomeA.type, "WELCOME");
  assert.equal(welcomeA.status, "AVAILABLE");

  assert.equal(welcomeA.discountPercent, program.welcomeDiscountPercent);

  assert.equal(welcomeA.maximumDiscount, program.welcomeMaximumDiscount);

  assert.equal(cardA.progress.availableRewards, 1);

  assert.ok(cardA.activity.some((event) => event.type === "MEMBER_ENROLLED"));

  assert.ok(cardA.activity.some((event) => event.type === "REWARD_ISSUED"));

  report("Customer identity, welcome reward and activity verified");

  // Scenario 4: Initial stamp progress and program terms.

  assert.equal(cardA.progress.availableStamps, 0);
  assert.equal(cardA.progress.progressPercent, 0);

  assert.equal(cardA.progress.requiredStamps, program.stampsRequired);

  assert.equal(cardA.progress.remainingStamps, program.stampsRequired);

  assert.equal(
    cardA.program.minimumQualifyingPurchase,
    program.minimumQualifyingPurchase,
  );

  assert.equal(
    await prisma.loyaltyStamp.count({
      where: { memberId: memberA.memberId },
    }),
    0,
  );

  // Also verify the card against real stamp records
  // left by our previous local checkout integration.

  const checkoutMember = await prisma.loyaltyMember.findFirst({
    where: {
      status: "ACTIVE",

      verifiedPhone: {
        not: null,
      },

      stamps: {
        some: {
          status: "AVAILABLE",
        },
      },
    },
  });

  if (checkoutMember) {
    const {
      generateLoyaltySessionToken,
      hashLoyaltySessionToken,
      getLoyaltySessionExpiration,
    } = await import("../../../src/lib/loyalty/auth-security");

    const token = generateLoyaltySessionToken();
    const now = new Date();

    await prisma.loyaltySession.create({
      data: {
        memberId: checkoutMember.id,

        tokenHash: hashLoyaltySessionToken(token),

        verifiedPhone: checkoutMember.verifiedPhone!,

        expiresAt: getLoyaltySessionExpiration(now),

        lastSeenAt: now,
      },
    });

    const checkoutCard = await loadCard(token);

    assert.ok(checkoutCard);

    assert.ok(
      checkoutCard.progress.availableStamps > 0,
      "Checkout fixture must contain usable stamps.",
    );

    const stampCount = await prisma.loyaltyStamp.count({
      where: {
        memberId: checkoutMember.id,
        status: "AVAILABLE",
      },
    });

    assert.ok(checkoutCard.progress.availableStamps <= stampCount);

    assert.equal(
      checkoutCard.progress.progressPercent,
      Math.min(
        100,
        Math.floor(
          (checkoutCard.progress.availableStamps /
            checkoutCard.progress.requiredStamps) *
            100,
        ),
      ),
    );

    await transaction((tx) => revokeLoyaltyCustomerSession(tx, token));

    report("Initial and existing checkout stamp progress verified");
  } else {
    report("Initial stamp progress verified");

    console.log(
      "NOTE: No existing unused-stamp fixture found. Non-zero progress was not exercised.",
    );
  }

  // Scenario 5: Expired reward exclusion.
  //
  // Use a separate temporary session that remains
  // valid beyond the welcome reward expiration.

  const {
    generateLoyaltySessionToken,
    hashLoyaltySessionToken,
    getLoyaltySessionExpiration,
  } = await import("../../../src/lib/loyalty/auth-security");

  const expirationTime = new Date(welcomeA.expiresAt.getTime() + 1000);

  const expirationToken = generateLoyaltySessionToken();

  await prisma.loyaltySession.create({
    data: {
      memberId: memberA.memberId,

      tokenHash: hashLoyaltySessionToken(expirationToken),

      verifiedPhone: memberA.phone,

      expiresAt: getLoyaltySessionExpiration(expirationTime),

      lastSeenAt: new Date(),
    },
  });

  const expiredRewardCard = await loadCard(expirationToken, expirationTime);

  assert.ok(expiredRewardCard);

  assert.equal(
    expiredRewardCard.rewards.some((reward) => reward.id === welcomeA.id),
    false,
  );

  assert.equal(expiredRewardCard.progress.availableRewards, 0);

  await transaction((tx) => revokeLoyaltyCustomerSession(tx, expirationToken));

  report("Expired rewards excluded from customer card");

  // Scenario 6: Customer data isolation.

  const cardB = await loadCard(memberB.sessionToken);

  assert.ok(cardB);

  assert.equal(cardB.customer.firstName, memberB.firstName);

  assert.ok(
    cardB.rewards.some((reward) => reward.id === memberB.welcomeRewardId),
  );

  assert.equal(
    cardB.rewards.some((reward) => reward.id === memberA.welcomeRewardId),
    false,
  );

  assert.equal(
    cardA.rewards.some((reward) => reward.id === memberB.welcomeRewardId),
    false,
  );

  const activityIdsA = new Set(cardA.activity.map((event) => event.id));

  assert.ok(cardB.activity.every((event) => !activityIdsA.has(event.id)));

  const serializedCard = JSON.stringify(cardA);

  for (const sensitiveValue of [
    memberA.phone,
    memberA.sessionToken,
    memberB.phone,
    memberB.sessionToken,
  ]) {
    assert.equal(serializedCard.includes(sensitiveValue), false);
  }

  for (const forbiddenKey of [
    "tokenHash",
    "codeHash",
    "verifiedPhone",
    "actorUserId",
    "previousState",
    "newState",
    "idempotencyKey",
  ]) {
    assert.equal(Object.hasOwn(cardA, forbiddenKey), false);
  }

  report("Customer card identity isolation verified");

  // Scenario 7: Activate communication consent.

  const consentCountBefore = await countConsentEvents(memberA.memberId);

  const enabledConsent = await updatePreferences(memberA.sessionToken, true);

  assert.ok(enabledConsent.success);

  assert.equal(enabledConsent.data.whatsappConsent, true);

  assert.equal(enabledConsent.data.changed, true);

  const consentEnabledCard = await loadCard(memberA.sessionToken);

  assert.ok(consentEnabledCard);

  assert.equal(consentEnabledCard.preferences.whatsappConsent, true);

  assert.equal(
    await countConsentEvents(memberA.memberId),
    consentCountBefore + 1,
  );

  const untouchedMember = await prisma.loyaltyMember.findUniqueOrThrow({
    where: { id: memberB.memberId },
  });

  assert.equal(untouchedMember.whatsappConsent, false);

  report("Marketing consent enabled and audited");

  // Scenario 8: Withdraw consent and cancel queued
  // WhatsApp messages without affecting digital cards.

  const pendingWhatsApp = await prisma.loyaltyNotification.create({
    data: {
      memberId: memberA.memberId,
      type: "WELCOME",
      channel: "WHATSAPP",
      status: "PENDING",

      title: "Local test",
      message: "Local test notification",

      recipientPhone: memberA.phone,

      idempotencyKey: `${marker}:whatsapp`,
    },
  });

  const digitalNotification = await prisma.loyaltyNotification.create({
    data: {
      memberId: memberA.memberId,
      type: "WELCOME",
      channel: "DIGITAL_CARD",
      status: "PENDING",

      title: "Local test",
      message: "Local digital notification",

      idempotencyKey: `${marker}:digital`,
    },
  });

  const disabledConsent = await updatePreferences(memberA.sessionToken, false);

  assert.ok(disabledConsent.success);

  assert.equal(disabledConsent.data.whatsappConsent, false);

  assert.equal(disabledConsent.data.changed, true);

  assert.equal(disabledConsent.data.cancelledNotifications, 1);

  const cancelledMessage = await prisma.loyaltyNotification.findUniqueOrThrow({
    where: { id: pendingWhatsApp.id },
  });

  assert.equal(cancelledMessage.status, "CANCELLED");

  assert.ok(cancelledMessage.cancelledAt);

  assert.equal(
    cancelledMessage.cancellationReason,
    "CUSTOMER_CONSENT_WITHDRAWN",
  );

  const preservedDigital = await prisma.loyaltyNotification.findUniqueOrThrow({
    where: { id: digitalNotification.id },
  });

  assert.equal(preservedDigital.status, "PENDING");

  const afterWithdrawal = await loadCard(memberA.sessionToken);

  assert.ok(afterWithdrawal);

  assert.equal(afterWithdrawal.preferences.whatsappConsent, false);

  assert.deepEqual(afterWithdrawal.rewards, cardA.rewards);

  assert.equal(
    afterWithdrawal.progress.availableStamps,
    cardA.progress.availableStamps,
  );

  report("Consent withdrawal cancels WhatsApp and preserves benefits");

  // Scenario 9: Repeated consent request.

  const countBeforeRepeat = await countConsentEvents(memberA.memberId);

  const repeated = await updatePreferences(memberA.sessionToken, false);

  assert.ok(repeated.success);

  assert.equal(repeated.data.changed, false);

  assert.equal(repeated.data.cancelledNotifications, 0);

  assert.equal(await countConsentEvents(memberA.memberId), countBeforeRepeat);

  report("Unchanged preferences produce no duplicate audit");

  // Scenario 10: Revoked and expired sessions.

  const revoked = await transaction((tx) =>
    revokeLoyaltyCustomerSession(tx, memberA.sessionToken),
  );

  assert.equal(revoked, true);

  assert.equal(await loadCard(memberA.sessionToken), null);

  const unauthorizedUpdate = await updatePreferences(
    memberA.sessionToken,
    true,
  );

  assert.equal(unauthorizedUpdate.success, false);

  const afterSessionExpiration = new Date(
    memberB.sessionExpiresAt.getTime() + 1000,
  );

  assert.equal(
    await loadCard(memberB.sessionToken, afterSessionExpiration),
    null,
  );

  report("Revoked and expired sessions cannot access customer card");

  console.log("\n================================");
  console.log(`${passed}/10 scenarios passed`);
  console.log("Database: teff_rewards_test");
  console.log("WhatsApp: DISABLED");
  console.log("Neon: NOT USED");
  console.log("================================");
}

main()
  .catch((error) => {
    console.error("\nCARD INTEGRATION FAILED");

    console.error(
      error instanceof Error ? error.name : "Unknown integration error",
    );

    console.error(
      error instanceof Error
        ? error.stack
            ?.split("\n")
            .filter((line) => /^\s+at /.test(line))
            .slice(0, 5)
            .join("\n")
        : "",
    );

    console.error(`Completed scenarios: ${passed}/10`);

    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
