import assert from "node:assert/strict";
import { randomUUID, randomInt } from "node:crypto";
import { spawn } from "node:child_process";
import bcrypt from "bcryptjs";

import { PrismaClient } from "../../../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

import { getLoyaltyLocalDate } from "../../../src/lib/loyalty/dates";

import { loadLoyaltyProgram } from "../../../src/lib/loyalty/program-repository";

import { loadLoyaltyMemberByCustomerId } from "../../../src/lib/loyalty/member-repository";

import { issueLoyaltyWelcomeReward } from "../../../src/lib/loyalty/welcome-issuance";

import { accumulateLoyaltyStamp } from "../../../src/lib/loyalty/stamp-accumulation";

import { issueAvailableLoyaltyMilestones } from "../../../src/lib/loyalty/milestone-issuance";

import { getWeeklySalesSnapshot } from "../../../src/lib/sales/weekly-review-snapshot";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("STOP: Local database URL missing.");
}

const databaseUrl = new URL(connectionString);

// Never allow this runner to connect to Neon.

assert.equal(databaseUrl.protocol, "postgresql:");
assert.equal(databaseUrl.hostname, "127.0.0.1");
assert.equal(databaseUrl.port, "5433");
assert.equal(databaseUrl.pathname, "/teff_rewards_test");
assert.equal(databaseUrl.username, "teff_local");
assert.equal(databaseUrl.search, "?sslmode=disable");

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString,
  }),
});

const baseUrl = "http://127.0.0.1:3102";
const marker = `rewards-test-${randomUUID()}`;

const email = `${marker}@example.invalid`;
const password = randomUUID() + randomUUID();

const cookies = new Map<string, string>();

let passed = 0;

function report(name: string) {
  passed++;
  console.log(`PASS ${passed}: ${name}`);
}

async function request(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);

  headers.set(
    "Cookie",
    [...cookies.entries()]
      .map(([name, value]) => `${name}=${value}`)
      .join("; "),
  );

  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(120000),
  });

  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(";")[0];
    const separator = pair.indexOf("=");

    if (separator > 0) {
      cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
  }

  return response;
}

async function authenticate(ownerId: number) {
  const csrfResponse = await request("/api/auth/csrf");

  assert.equal(csrfResponse.status, 200);

  const { csrfToken } = await csrfResponse.json();

  assert.ok(csrfToken);

  await request("/api/auth/callback/credentials", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      csrfToken,
      email,
      password,
      callbackUrl: `${baseUrl}/staff`,
    }),
  });

  const sessionResponse = await request("/api/auth/session");

  const session = await sessionResponse.json();

  assert.equal(session.user?.id, String(ownerId));
  assert.equal(session.user?.role, "OWNER");

  console.log("PASS: Staff authentication verified.");
}

async function main() {
  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  assert.equal(identity[0].database, "teff_rewards_test");

  console.log("Database: LOCAL PostgreSQL");
  console.log("Neon: NOT USED");

  const now = new Date();

  const launchedAt = new Date(now.getTime() - 10 * 86400000);

  const program = await prisma.loyaltyProgram.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      status: "ACTIVE",
      launchedAt,
      digitalNotificationsEnabled: false,
      whatsappNotificationsEnabled: false,
    },
  });

  assert.equal(program.status, "ACTIVE");
  assert.equal(program.stampsRequired, 5);
  assert.equal(program.minimumQualifyingPurchase, 60000);
  assert.equal(program.welcomeDiscountPercent, 10);
  assert.equal(program.rewardDiscountPercent, 20);

  const owner = await prisma.user.create({
    data: {
      name: marker,
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: "OWNER",
      active: true,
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

  await prisma.employeeService.create({
    data: {
      employeeId: employee.id,
      serviceId: service.id,
    },
  });

  async function createCustomer(suffix: string, enrolled: boolean) {
    const phone = `+1202555${randomInt(1000, 10000)}`;

    const customer = await prisma.customer.create({
      data: {
        name: `${marker}-${suffix}`,
        phone,
      },
    });

    if (enrolled) {
      const acceptedAt = new Date(now.getTime() - 6 * 86400000);

      await prisma.loyaltyMember.create({
        data: {
          customerId: customer.id,
          status: "ACTIVE",
          verifiedPhone: phone,
          phoneVerifiedAt: acceptedAt,
          enrolledAt: acceptedAt,
          termsAcceptedAt: acceptedAt,
          termsVersion: "local-test",
          privacyPolicyAcceptedAt: acceptedAt,
          privacyPolicyVersion: "local-test",
          whatsappConsent: false,
        },
      });
    }

    return customer;
  }

  async function createAppointment(
    customerId: number,
    price: number,
    date: Date = new Date(),
    status = "IN_PROGRESS",
  ) {
    return prisma.appointment.create({
      data: {
        customerId,
        employeeId: employee.id,
        date: new Date(`${getLoyaltyLocalDate(date)}T00:00:00.000Z`),
        startTime: "10:00",
        duration: 60,
        status,
        appointmentServices: {
          create: {
            serviceId: service.id,
            bookedPrice: price,
            bookedDuration: 60,
          },
        },
      },
    });
  }

  function checkoutPayload(
    appointmentId: number,
    price: number,
    payment: number,
    rewardId?: number,
  ) {
    return {
      appointmentId,
      appointmentIds: [appointmentId],

      serviceIds: [service.id],
      addonIds: [],

      servicePrices: [
        {
          serviceId: service.id,
          price,
        },
      ],

      addonPrices: [],
      discountTotal: 0,

      ...(rewardId !== undefined ? { loyaltyRewardId: rewardId } : {}),

      payments: [
        {
          paymentMethod: "CASH",
          amount: payment,
        },
      ],

      tips: [],
    };
  }

  async function submit(payload: ReturnType<typeof checkoutPayload>) {
    const response = await request("/api/checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    return {
      status: response.status,
      data,
    };
  }

  async function checkout(
    appointmentId: number,
    price: number,
    payment: number,
    commissionBase: number,
    rewardId?: number,
  ) {
    const result = await submit(
      checkoutPayload(appointmentId, price, payment, rewardId),
    );

    assert.equal(result.status, 201, JSON.stringify(result.data));

    const sale = await prisma.sale.findUniqueOrThrow({
      where: {
        id: result.data.saleId,
      },
      include: {
        commissions: true,
        payments: true,
        loyaltyRedemption: true,
        loyaltyStamps: true,
      },
    });

    assert.equal(sale.subtotal, price);
    assert.equal(sale.finalTotal, payment);
    assert.equal(sale.discountTotal, price - payment);

    assert.equal(sale.commissions.length, 1);
    assert.equal(sale.commissions[0].commissionBase, commissionBase);
    assert.equal(
      sale.commissions[0].commissionAmount,
      Math.round(commissionBase * 0.5),
    );

    assert.equal(
      sale.payments.reduce((total, item) => total + item.amount, 0),
      payment,
    );

    return {
      sale,
      response: result.data,
    };
  }

  async function stampCount(customerId: number) {
    return prisma.loyaltyStamp.count({
      where: {
        member: {
          customerId,
        },
      },
    });
  }

  // Generate legitimate historical visit fixtures
  // using the actual loyalty accumulation service.

  async function seedHistoricalVisits(customerId: number, count: number) {
    for (let index = count; index >= 1; index--) {
      const visitedAt = new Date(now.getTime() - index * 86400000);

      const appointment = await createAppointment(
        customerId,
        100000,
        visitedAt,
        "COMPLETED",
      );

      await prisma.$transaction(async (tx) => {
        const configuration = await loadLoyaltyProgram(tx);

        assert.ok(configuration.success);

        const membership = await loadLoyaltyMemberByCustomerId(
          tx,
          customerId,
          now,
        );

        assert.ok(membership.success);

        const sale = await tx.sale.create({
          data: {
            subtotal: 100000,
            discountTotal: 0,
            finalTotal: 100000,
            createdAt: visitedAt,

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

        const accumulated = await accumulateLoyaltyStamp(tx, {
          program: configuration.data,
          member: membership.data.member,
          customerId,
          saleId: sale.id,
          visitAt: visitedAt,
          now: visitedAt,
          saleCompleted: true,
          purchase: {
            customerId,
            eligibleSubtotal: 100000,
            excludedSubtotal: 0,
            allocatedRegularDiscount: 0,
            allocatedLoyaltyDiscount: 0,
            finalEligibleAmount: 100000,
          },
          usedLoyaltyReward: false,
          actorUserId: owner.id,
        });

        assert.equal(accumulated.status, "AWARDED", String(accumulated.reason));

        await issueAvailableLoyaltyMilestones(tx, {
          program: configuration.data,
          member: accumulated.member,
          now,
          actorUserId: owner.id,
        });
      });
    }
  }

  const server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "dev",
      "--hostname",
      "127.0.0.1",
      "--port",
      "3102",
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        DATABASE_URL: connectionString,
        TEST_DATABASE_URL: connectionString,
        DIRECT_URL: connectionString,
        NODE_ENV: "development",
        AUTH_SECRET: randomUUID() + randomUUID(),
        AUTH_URL: baseUrl,
        AUTH_TRUST_HOST: "true",
        NEXTAUTH_URL: baseUrl,
        TEFF_LOYALTY_CHECKOUT_ENABLED: "true",
        TEFF_ATTRIBUTED_CHECKOUT_TEST: "false",
        TEFF_ATTRIBUTED_CHECKOUT_ENABLED: "false",
        TEFF_PAYROLL_TEST: "false",
      },
    },
  );

  try {
    console.log("Starting local checkout server...");

    let ready = false;

    for (let attempt = 0; attempt < 90; attempt++) {
      if (server.exitCode !== null) {
        throw new Error("Local server exited.");
      }

      try {
        const response = await fetch(`${baseUrl}/api/auth/csrf`, {
          signal: AbortSignal.timeout(3000),
        });

        if (response.ok) {
          ready = true;
          break;
        }
      } catch {
        // Server is still starting.
      }

      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    assert.ok(ready, "Local server did not start.");

    await authenticate(owner.id);

    // Scenario 1: Ordinary non-member checkout.

    const ordinary = await createCustomer("ordinary", false);

    const ordinaryAppointment = await createAppointment(ordinary.id, 100000);

    const ordinaryResult = await checkout(
      ordinaryAppointment.id,
      100000,
      100000,
      100000,
    );

    assert.equal(ordinaryResult.response.loyalty, undefined);

    report("Ordinary checkout");

    // Scenario 2: Qualifying purchase.

    const regular = await createCustomer("regular-member", true);

    const regularAppointment = await createAppointment(regular.id, 100000);

    const regularResult = await checkout(
      regularAppointment.id,
      100000,
      100000,
      100000,
    );

    assert.equal(regularResult.response.loyalty.stampAwarded, true);

    assert.equal(await stampCount(regular.id), 1);

    report("Automatic qualifying stamp");

    // Scenario 3: Below minimum.

    const small = await createCustomer("below-minimum", true);

    const smallAppointment = await createAppointment(small.id, 50000);

    const smallResult = await checkout(
      smallAppointment.id,
      50000,
      50000,
      50000,
    );

    assert.equal(smallResult.response.loyalty.stampAwarded, false);

    assert.equal(await stampCount(small.id), 0);

    report("Purchase below qualifying minimum");

    // Scenario 4: Welcome discount.

    const welcome = await createCustomer("welcome", true);

    const welcomeReward = await prisma.$transaction(async (tx) => {
      const configuration = await loadLoyaltyProgram(tx);

      assert.ok(configuration.success);

      const membership = await loadLoyaltyMemberByCustomerId(
        tx,
        welcome.id,
        now,
      );

      assert.ok(membership.success);

      const issued = await issueLoyaltyWelcomeReward(tx, {
        program: configuration.data,
        member: membership.data.member,
        isNewCustomer: true,
        now,
        actorUserId: owner.id,
      });

      assert.equal(issued.status, "ISSUED", String(issued.reason));

      assert.ok(issued.reward);

      return issued.reward;
    });

    const welcomeAppointment = await createAppointment(welcome.id, 100000);

    const welcomeResult = await checkout(
      welcomeAppointment.id,
      100000,
      90000,
      90000,
      welcomeReward.id,
    );

    assert.equal(
      welcomeResult.sale.loyaltyRedemption?.protectedCommissionBaseAmount,
      0,
    );

    assert.equal(
      welcomeResult.response.loyalty.redeemedRewardId,
      welcomeReward.id,
    );

    report("Welcome discount — shared commission");

    // Scenario 5: Milestone reward.

    const milestone = await createCustomer("milestone", true);

    await seedHistoricalVisits(milestone.id, 5);

    const milestoneReward = await prisma.loyaltyReward.findFirstOrThrow({
      where: {
        member: {
          customerId: milestone.id,
        },
        type: "VISIT_MILESTONE",
        status: "AVAILABLE",
      },
    });

    const milestoneAppointment = await createAppointment(milestone.id, 100000);

    const milestoneResult = await checkout(
      milestoneAppointment.id,
      100000,
      80000,
      100000,
      milestoneReward.id,
    );

    assert.equal(
      milestoneResult.sale.loyaltyRedemption?.protectedCommissionBaseAmount,
      20000,
    );

    assert.equal(
      milestoneResult.response.loyalty.redeemedRewardId,
      milestoneReward.id,
    );

    report("Milestone discount — protected commission");

    // Scenario 6: Fifth stamp.

    const fifth = await createCustomer("fifth-stamp", true);

    await seedHistoricalVisits(fifth.id, 4);

    const fifthAppointment = await createAppointment(fifth.id, 100000);

    const fifthResult = await checkout(
      fifthAppointment.id,
      100000,
      100000,
      100000,
    );

    assert.equal(fifthResult.response.loyalty.issuedRewardCount, 1);

    const earnedRewardCount = await prisma.loyaltyReward.count({
      where: {
        member: {
          customerId: fifth.id,
        },
        type: "VISIT_MILESTONE",
        status: "AVAILABLE",
      },
    });

    assert.equal(earnedRewardCount, 1);

    report("Fifth stamp unlocks reward");

    // Scenario 7: Same-day stamp prevention.

    const secondAppointment = await createAppointment(regular.id, 100000);

    const secondResult = await checkout(
      secondAppointment.id,
      100000,
      100000,
      100000,
    );

    assert.equal(secondResult.response.loyalty.stampAwarded, false);

    assert.equal(await stampCount(regular.id), 1);

    report("Daily stamp limit");

    // Scenario 8: Concurrent duplicate checkout.

    const concurrent = await createCustomer("concurrent", true);

    const concurrentAppointment = await createAppointment(
      concurrent.id,
      100000,
    );

    const payload = checkoutPayload(concurrentAppointment.id, 100000, 100000);

    const attempts = await Promise.all([submit(payload), submit(payload)]);

    assert.equal(
      attempts.filter((attempt) => attempt.status === 201).length,
      1,
    );

    assert.equal(
      attempts.filter((attempt) => attempt.status === 409).length,
      1,
    );

    assert.equal(
      await prisma.saleAppointment.count({
        where: {
          appointmentId: concurrentAppointment.id,
        },
      }),
      1,
    );

    assert.equal(await stampCount(concurrent.id), 1);

    report("Concurrent duplicate checkout prevention");

    // Scenario 9: Invalid payment.

    const invalid = await createCustomer("invalid-payment", true);

    const invalidAppointment = await createAppointment(invalid.id, 100000);

    const rejected = await submit(
      checkoutPayload(invalidAppointment.id, 100000, 90000),
    );

    assert.equal(rejected.status, 400);

    assert.equal(
      await prisma.saleAppointment.count({
        where: {
          appointmentId: invalidAppointment.id,
        },
      }),
      0,
    );

    assert.equal(await stampCount(invalid.id), 0);

    const unchangedAppointment = await prisma.appointment.findUniqueOrThrow({
      where: {
        id: invalidAppointment.id,
      },
    });

    assert.equal(unchangedAppointment.status, "IN_PROGRESS");

    report("Invalid payment leaves records unchanged");

    // Scenario 10: Weekly reconciliation.

    const monday = new Date(`${getLoyaltyLocalDate()}T00:00:00.000Z`);

    const weekday = monday.getUTCDay();

    monday.setUTCDate(monday.getUTCDate() - (weekday === 0 ? 6 : weekday - 1));

    const week = monday.toISOString().slice(0, 10);

    const snapshot = await prisma.$transaction((tx) =>
      getWeeklySalesSnapshot(tx, week),
    );

    assert.equal(snapshot.canReview, true, JSON.stringify(snapshot.issues));

    report("Weekly financial reconciliation");

    console.log("\n================================");
    console.log(`${passed}/10 scenarios passed`);
    console.log("Database: teff_rewards_test");
    console.log("Neon: NOT USED");
    console.log("================================");
  } finally {
    server.kill("SIGTERM");
  }
}

main()
  .catch((error) => {
    console.error("\nINTEGRATION TEST FAILED:");
    console.error(error);
    console.error(`Completed scenarios: ${passed}/10`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
