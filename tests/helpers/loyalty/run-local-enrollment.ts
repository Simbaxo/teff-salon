import assert from "node:assert/strict";
import { randomUUID, randomBytes, randomInt } from "node:crypto";

import { PrismaClient, Prisma } from "../../../src/generated/prisma/client";

import { PrismaPg } from "@prisma/adapter-pg";

import { createLoyaltyVerification } from "../../../src/lib/loyalty/verification-service";

import {
  deliverLoyaltyVerification,
  registerLocalLoyaltyDeliveryHandler,
  clearLocalLoyaltyDeliveryHandler,
} from "../../../src/lib/loyalty/verification-delivery";

import { enrollLoyaltyCustomer } from "../../../src/lib/loyalty/enrollment-service";

import {
  loginLoyaltyMember,
  loadLoyaltyCustomerSession,
  revokeLoyaltyCustomerSession,
} from "../../../src/lib/loyalty/session-service";

import { hashLoyaltySessionToken } from "../../../src/lib/loyalty/auth-security";

import { getLoyaltyLocalDate } from "../../../src/lib/loyalty/dates";

// Strict local database protection.

assert.equal(process.env.NODE_ENV, "test");

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString, "Database URL missing.");

const databaseUrl = new URL(connectionString);

assert.equal(databaseUrl.protocol, "postgresql:");
assert.equal(databaseUrl.hostname, "127.0.0.1");
assert.equal(databaseUrl.port, "5433");
assert.equal(databaseUrl.pathname, "/teff_rewards_test");
assert.equal(databaseUrl.username, "teff_local");
assert.equal(databaseUrl.search, "?sslmode=disable");

// Temporary authentication configuration.
// Never modify .env or use production secrets.

process.env.TEFF_LOYALTY_AUTH_SECRET = randomBytes(32).toString("hex");

process.env.TEFF_LOYALTY_DELIVERY_MODE = "local-test";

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

const marker = `enrollment-test-${randomUUID()}`;

const deliveredCodes = new Map<string, string>();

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
      where: {
        verifiedPhone: phone,
      },
    });

    const verification = await prisma.loyaltyVerification.findFirst({
      where: { phone },
    });

    if (!customer && !member && !verification) {
      return phone;
    }
  }

  throw new Error("Could not generate unique test phone.");
}

async function requestCode(phone: string, now = new Date()) {
  const result = await transaction((tx) =>
    createLoyaltyVerification(tx, {
      phone,
      now,
    }),
  );

  assert.ok(result.success, "Verification challenge creation failed.");

  const delivery = await deliverLoyaltyVerification(result.data);

  assert.equal(delivery.delivered, true);

  const code = deliveredCodes.get(result.data.challengeId);

  assert.ok(code);

  return {
    challengeId: result.data.challengeId,
    phone: result.data.phone,
    code,
    expiresAt: result.data.expiresAt,
  };
}

type Challenge = Awaited<ReturnType<typeof requestCode>>;

function enrollmentInput(challenge: Challenge, name: string, now = new Date()) {
  return {
    challengeId: challenge.challengeId,
    phone: challenge.phone,
    code: challenge.code,
    name,

    acceptedTerms: true,
    acceptedPrivacyPolicy: true,
    whatsappConsent: false,

    termsVersion: "local-test-v1",
    privacyPolicyVersion: "local-test-v1",

    now,
  };
}

async function enroll(challenge: Challenge, name: string) {
  return transaction((tx) =>
    enrollLoyaltyCustomer(tx, enrollmentInput(challenge, name)),
  );
}

async function main() {
  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  assert.equal(identity[0].database, "teff_rewards_test");

  console.log("Database: LOCAL PostgreSQL");
  console.log("Neon: NOT USED");
  console.log("WhatsApp: SIMULATED DELIVERY");

  const program = await prisma.loyaltyProgram.findUniqueOrThrow({
    where: { id: 1 },
  });

  assert.equal(program.status, "ACTIVE");
  assert.equal(program.welcomeDiscountEnabled, true);
  assert.equal(program.welcomeDiscountPercent, 10);
  assert.equal(program.welcomeMaximumDiscount, 20000);
  assert.equal(program.whatsappNotificationsEnabled, false);
  assert.equal(program.digitalNotificationsEnabled, false);

  registerLocalLoyaltyDeliveryHandler(async (input) => {
    deliveredCodes.set(input.challengeId, input.code);
  });

  // Scenario 1: Create a verification challenge.

  const newPhone = await createUniquePhone();

  const newChallenge = await requestCode(newPhone);

  assert.match(newChallenge.code, /^\d{6}$/);

  const storedChallenge = await prisma.loyaltyVerification.findUniqueOrThrow({
    where: {
      id: newChallenge.challengeId,
    },
  });

  assert.equal(storedChallenge.status, "PENDING");
  assert.equal(storedChallenge.attempts, 0);
  assert.equal(storedChallenge.maxAttempts, 5);

  assert.notEqual(storedChallenge.codeHash, newChallenge.code);

  assert.match(storedChallenge.codeHash, /^[a-f0-9]{64}$/);

  report("Secure verification challenge created");

  // Scenario 2: Incorrect verification code.

  const incorrectCode = newChallenge.code === "000000" ? "111111" : "000000";

  const incorrect = await transaction((tx) =>
    enrollLoyaltyCustomer(tx, {
      ...enrollmentInput(newChallenge, `${marker}-new`),
      code: incorrectCode,
    }),
  );

  assert.equal(incorrect.success, false);

  if (!incorrect.success) {
    assert.equal(incorrect.reason, "INVALID_VERIFICATION_CODE");
  }

  const afterIncorrect = await prisma.loyaltyVerification.findUniqueOrThrow({
    where: {
      id: newChallenge.challengeId,
    },
  });

  assert.equal(afterIncorrect.attempts, 1);

  assert.equal(
    await prisma.customer.count({
      where: { phone: newPhone },
    }),
    0,
  );

  report("Incorrect OTP rejected and attempt recorded");

  // Scenario 3: New customer enrollment.

  const newEnrollment = await enroll(newChallenge, `${marker}-new`);

  assert.ok(newEnrollment.success);

  assert.equal(newEnrollment.data.welcomeRewardIssued, true);

  const newMember = await prisma.loyaltyMember.findUniqueOrThrow({
    where: {
      id: newEnrollment.data.memberId,
    },
  });

  assert.equal(newMember.verifiedPhone, newPhone);
  assert.equal(newMember.status, "ACTIVE");
  assert.equal(newMember.whatsappConsent, false);
  assert.ok(newMember.termsAcceptedAt);
  assert.ok(newMember.privacyPolicyAcceptedAt);

  const welcome = await prisma.loyaltyReward.findUniqueOrThrow({
    where: {
      id: newEnrollment.data.welcomeRewardId!,
    },
  });

  assert.equal(welcome.type, "WELCOME");
  assert.equal(welcome.status, "AVAILABLE");
  assert.equal(welcome.discountPercent, 10);
  assert.equal(welcome.maximumDiscount, 20000);
  assert.equal(welcome.protectTechnicianCommissions, false);

  const auditEvents = await prisma.loyaltyAuditLog.findMany({
    where: {
      memberId: newMember.id,
    },
    select: {
      action: true,
    },
  });

  const actions = auditEvents.map((event) => event.action);

  assert.ok(actions.includes("MEMBER_ENROLLED"));
  assert.ok(actions.includes("PHONE_VERIFIED"));
  assert.ok(actions.includes("CONSENT_UPDATED"));
  assert.ok(actions.includes("REWARD_ISSUED"));

  const storedSession = await prisma.loyaltySession.findUniqueOrThrow({
    where: {
      tokenHash: hashLoyaltySessionToken(newEnrollment.data.sessionToken),
    },
  });

  assert.equal(storedSession.memberId, newMember.id);

  assert.notEqual(storedSession.tokenHash, newEnrollment.data.sessionToken);

  report("New enrollment, consent, welcome reward and session");

  // Scenario 4: Existing customer profile is preserved.

  const existingPhone = await createUniquePhone();

  const existingCustomer = await prisma.customer.create({
    data: {
      name: `${marker}-original-name`,
      phone: existingPhone,
      email: `${marker}@example.invalid`,
    },
  });

  const existingChallenge = await requestCode(existingPhone);

  const existingEnrollment = await enroll(
    existingChallenge,
    `${marker}-replacement-name`,
  );

  assert.ok(existingEnrollment.success);

  assert.equal(existingEnrollment.data.customerId, existingCustomer.id);

  const preservedCustomer = await prisma.customer.findUniqueOrThrow({
    where: {
      id: existingCustomer.id,
    },
  });

  assert.equal(preservedCustomer.name, existingCustomer.name);

  assert.equal(preservedCustomer.email, existingCustomer.email);

  assert.equal(
    await prisma.customer.count({
      where: { phone: existingPhone },
    }),
    1,
  );

  report("Existing customer preserved without duplication");

  // Scenario 5: Previous paying customer.

  const previousPhone = await createUniquePhone();

  const previousCustomer = await prisma.customer.create({
    data: {
      name: `${marker}-previous-customer`,
      phone: previousPhone,
    },
  });

  const employee = await prisma.employee.create({
    data: {
      name: `${marker}-technician`,
      active: true,
      isBookable: true,
    },
  });

  const service = await prisma.service.create({
    data: {
      nameEs: `${marker}-service`,
      nameEn: "Test service",
      category: "TEST",
      price: 100000,
      estimatedDuration: 60,
    },
  });

  const serviceDate = new Date(`${getLoyaltyLocalDate()}T00:00:00.000Z`);

  const appointment = await prisma.appointment.create({
    data: {
      customerId: previousCustomer.id,
      employeeId: employee.id,
      date: serviceDate,
      startTime: "10:00",
      duration: 60,
      status: "COMPLETED",

      appointmentServices: {
        create: {
          serviceId: service.id,
          bookedPrice: 100000,
          bookedDuration: 60,
        },
      },
    },
  });

  await prisma.sale.create({
    data: {
      subtotal: 100000,
      discountTotal: 0,
      finalTotal: 100000,

      saleAppointments: {
        create: {
          appointmentId: appointment.id,
        },
      },

      lineItems: {
        create: {
          itemType: "SERVICE",
          itemId: service.id,
          itemName: service.nameEs,
          unitPrice: 100000,
          employeeId: employee.id,
          appointmentId: appointment.id,
        },
      },

      payments: {
        create: {
          paymentMethod: "CASH",
          amount: 100000,
        },
      },

      commissions: {
        create: {
          employeeId: employee.id,
          commissionBase: 100000,
          commissionRate: 50,
          commissionAmount: 50000,
        },
      },
    },
  });

  const previousChallenge = await requestCode(previousPhone);

  const previousEnrollment = await enroll(
    previousChallenge,
    previousCustomer.name,
  );

  assert.ok(previousEnrollment.success);

  assert.equal(previousEnrollment.data.welcomeRewardIssued, false);

  assert.equal(
    await prisma.loyaltyReward.count({
      where: {
        memberId: previousEnrollment.data.memberId,
        type: "WELCOME",
      },
    }),
    0,
  );

  report("Previous paying customer receives no welcome reward");

  // Scenario 6: Prevent OTP reuse.

  const reused = await enroll(newChallenge, `${marker}-new`);

  assert.equal(reused.success, false);

  if (!reused.success) {
    assert.equal(reused.reason, "INVALID_VERIFICATION");
  }

  assert.equal(
    await prisma.loyaltyMember.count({
      where: {
        customerId: newEnrollment.data.customerId,
      },
    }),
    1,
  );

  assert.equal(
    await prisma.loyaltyReward.count({
      where: {
        memberId: newMember.id,
        type: "WELCOME",
      },
    }),
    1,
  );

  report("Consumed verification code cannot be reused");

  // Scenario 7: Existing member login.
  //
  // Advance the service clock beyond the resend cooldown.
  // This avoids waiting 60 seconds during local testing.

  const loginTime = new Date(Date.now() + 61_000);

  const loginChallenge = await requestCode(newPhone, loginTime);

  const login = await transaction((tx) =>
    loginLoyaltyMember(tx, {
      challengeId: loginChallenge.challengeId,
      phone: newPhone,
      code: loginChallenge.code,
      now: loginTime,
    }),
  );

  assert.ok(login.success);

  assert.equal(login.data.memberId, newMember.id);

  const authenticatedSession = await transaction((tx) =>
    loadLoyaltyCustomerSession(tx, login.data.sessionToken, loginTime),
  );

  assert.ok(authenticatedSession);

  assert.equal(authenticatedSession.member.id, newMember.id);

  report("Existing member login and session validation");

  // Scenario 8: Logout.

  const revoked = await transaction((tx) =>
    revokeLoyaltyCustomerSession(tx, login.data.sessionToken, loginTime),
  );

  assert.equal(revoked, true);

  const revokedSession = await transaction((tx) =>
    loadLoyaltyCustomerSession(tx, login.data.sessionToken, loginTime),
  );

  assert.equal(revokedSession, null);

  report("Logout revokes customer session");

  // Scenario 9: Required consent.

  const consentPhone = await createUniquePhone();

  const consentChallenge = await requestCode(consentPhone);

  const missingConsent = await transaction((tx) =>
    enrollLoyaltyCustomer(tx, {
      ...enrollmentInput(consentChallenge, `${marker}-consent`),
      acceptedTerms: false,
    }),
  );

  assert.equal(missingConsent.success, false);

  if (!missingConsent.success) {
    assert.equal(missingConsent.reason, "CONSENT_REQUIRED");
  }

  assert.equal(
    await prisma.customer.count({
      where: { phone: consentPhone },
    }),
    0,
  );

  report("Enrollment requires mandatory consent");

  // Scenario 10: OTP expiration and request limits.

  const expirationPhone = await createUniquePhone();

  const expirationChallenge = await requestCode(expirationPhone);

  const cooldown = await transaction((tx) =>
    createLoyaltyVerification(tx, {
      phone: expirationPhone,
      now: new Date(),
    }),
  );

  assert.equal(cooldown.success, false);

  if (!cooldown.success) {
    assert.equal(cooldown.reason, "RESEND_TOO_SOON");
  }

  const expired = await transaction((tx) =>
    enrollLoyaltyCustomer(tx, {
      ...enrollmentInput(expirationChallenge, `${marker}-expired`),
      now: new Date(expirationChallenge.expiresAt.getTime() + 1),
    }),
  );

  assert.equal(expired.success, false);

  if (!expired.success) {
    assert.equal(expired.reason, "VERIFICATION_EXPIRED");
  }

  const rateLimitPhone = await createUniquePhone();

  const initialTime = Date.now();

  for (let index = 0; index < 5; index++) {
    const challenge = await transaction((tx) =>
      createLoyaltyVerification(tx, {
        phone: rateLimitPhone,
        now: new Date(initialTime + index * 61_000),
      }),
    );

    assert.ok(challenge.success);
  }

  const rateLimited = await transaction((tx) =>
    createLoyaltyVerification(tx, {
      phone: rateLimitPhone,
      now: new Date(initialTime + 5 * 61_000),
    }),
  );

  assert.equal(rateLimited.success, false);

  if (!rateLimited.success) {
    assert.equal(rateLimited.reason, "VERIFICATION_RATE_LIMIT");
  }

  report("OTP expiration, resend cooldown and hourly limits");

  console.log("\n================================");
  console.log(`${passed}/10 scenarios passed`);
  console.log("Database: teff_rewards_test");
  console.log("WhatsApp: SIMULATED");
  console.log("Neon: NOT USED");
  console.log("================================");
}

main()
  .catch((error) => {
    console.error("\nENROLLMENT INTEGRATION FAILED:");

    // Avoid printing assertion payloads containing
    // verification codes or session tokens.
    console.error(
      error instanceof Error
        ? error.stack?.split("\n").slice(0, 6).join("\n")
        : "Unknown integration error",
    );

    console.error(`Completed scenarios: ${passed}/10`);

    process.exitCode = 1;
  })
  .finally(async () => {
    clearLocalLoyaltyDeliveryHandler();
    deliveredCodes.clear();

    await prisma.$disconnect();
  });
