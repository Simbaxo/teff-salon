import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
  PrismaClient,
  type LoyaltyNotificationStatus,
} from "../../../src/generated/prisma/client";

import { PrismaPg } from "@prisma/adapter-pg";

import {
  registerLocalNotificationDeliveryHandler,
  clearLocalNotificationDeliveryHandler,
} from "../../../src/lib/loyalty/notification-delivery-adapter";

import { runLoyaltyNotificationDeliveryWorker } from "../../../src/lib/loyalty/notification-delivery-worker";

// Strict isolated database protection.

assert.equal(process.env.NODE_ENV, "test");

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString);

const url = new URL(connectionString);

assert.equal(url.protocol, "postgresql:");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "5433");
assert.equal(url.username, "teff_local");
assert.equal(url.pathname, "/teff_rewards_history_test");
assert.equal(url.search, "?sslmode=disable");

process.env.TEFF_LOYALTY_NOTIFICATION_DELIVERY_MODE = "local-test";

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString,
  }),
});

const marker = `notification-delivery-test:${randomUUID()}`;

const fixtureIds: number[] = [];

type Scenario =
  | "accepted"
  | "retry"
  | "uncertain"
  | "no-consent"
  | "stuck"
  | "exhausted";

const scenarios = new Map<number, Scenario>();

const providerCalls = new Map<number, number>();

async function main() {
  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  assert.equal(identity[0]?.database, "teff_rewards_history_test");

  const program = await prisma.loyaltyProgram.findUniqueOrThrow({
    where: { id: 1 },
  });

  assert.equal(program.status, "ACTIVE");
  assert.equal(program.version, 7);
  assert.equal(program.whatsappNotificationsEnabled, false);

  const memberA = await prisma.loyaltyMember.findUniqueOrThrow({
    where: { id: 18 },
    include: { customer: true },
  });

  const memberB = await prisma.loyaltyMember.findUniqueOrThrow({
    where: { id: 17 },
    include: { customer: true },
  });

  assert.ok(memberA.customer.name.includes("notification-test-"));

  assert.ok(memberB.customer.name.startsWith("rewards-test-"));

  assert.equal(memberA.status, "ACTIVE");
  assert.equal(memberB.status, "ACTIVE");

  assert.equal(memberA.whatsappConsent, false);
  assert.equal(memberB.whatsappConsent, false);

  assert.ok(memberA.verifiedPhone);
  assert.ok(memberB.verifiedPhone);

  // Refuse to process unrelated queue records.

  const existingQueue = await prisma.loyaltyNotification.count({
    where: {
      channel: "WHATSAPP",
      status: {
        in: ["PENDING", "PROCESSING"],
      },
    },
  });

  assert.equal(existingQueue, 0, "Existing delivery queue must be empty.");

  try {
    await prisma.loyaltyProgram.update({
      where: { id: 1 },
      data: {
        whatsappNotificationsEnabled: true,
      },
    });

    await prisma.loyaltyMember.update({
      where: { id: memberA.id },
      data: {
        whatsappConsent: true,
        whatsappConsentUpdatedAt: new Date(),
      },
    });

    async function createFixture(
      scenario: Scenario,
      member: typeof memberA = memberA,
    ) {
      const now = new Date();

      const status: LoyaltyNotificationStatus =
        scenario === "stuck" ? "PROCESSING" : "PENDING";

      const attempts =
        scenario === "exhausted" ? 3 : scenario === "stuck" ? 1 : 0;

      const notification = await prisma.loyaltyNotification.create({
        data: {
          memberId: member.id,

          type: "WELCOME",
          channel: "WHATSAPP",
          status,

          title: "Verificación local",
          message: "Mensaje simulado de TEFF Rewards.",

          recipientPhone: member.verifiedPhone,

          idempotencyKey: `${marker}:${scenario}`,

          scheduledFor: now,

          attempts,
          maxAttempts: 3,

          lockedAt:
            scenario === "stuck" ? new Date(now.getTime() - 20 * 60_000) : null,

          lockToken: scenario === "stuck" ? randomUUID() : null,
        },
      });

      fixtureIds.push(notification.id);

      scenarios.set(notification.id, scenario);

      return notification.id;
    }

    const acceptedId = await createFixture("accepted");

    const retryId = await createFixture("retry");

    const uncertainId = await createFixture("uncertain");

    const noConsentId = await createFixture("no-consent", memberB);

    const stuckId = await createFixture("stuck");

    const exhaustedId = await createFixture("exhausted");

    registerLocalNotificationDeliveryHandler(async (input) => {
      const scenario = scenarios.get(input.notificationId);

      assert.ok(scenario);

      const calls = (providerCalls.get(input.notificationId) ?? 0) + 1;

      providerCalls.set(input.notificationId, calls);

      if (scenario === "accepted") {
        return {
          accepted: true,
          providerMessageId: `local-test:${randomUUID()}`,
        };
      }

      if (scenario === "retry") {
        if (calls === 1) {
          return {
            accepted: false,
            reason: "PROVIDER_TEMPORARY_ERROR",
            retryable: true,
          };
        }

        return {
          accepted: true,
          providerMessageId: `local-test:${randomUUID()}`,
        };
      }

      if (scenario === "uncertain") {
        return {
          accepted: false,
          reason: "PROVIDER_TIMEOUT_UNCERTAIN",
          retryable: false,
        };
      }

      throw new Error("Unexpected provider invocation");
    });

    const first = await runLoyaltyNotificationDeliveryWorker(prisma);

    assert.equal(first.status, "completed");
    assert.equal(first.sent, 1);
    assert.equal(first.retriesScheduled, 1);
    assert.equal(first.failed, 1);
    assert.equal(first.cancelled, 1);
    assert.equal(first.recovered, 1);
    assert.equal(first.exhausted, 1);
    assert.equal(first.errors, 0);

    function load(id: number) {
      return prisma.loyaltyNotification.findUniqueOrThrow({
        where: { id },
      });
    }

    const accepted = await load(acceptedId);

    assert.equal(accepted.status, "SENT");
    assert.ok(accepted.providerMessageId);
    assert.ok(accepted.sentAt);
    assert.equal(accepted.deliveredAt, null);
    assert.equal(accepted.attempts, 1);

    console.log("PASS: Provider acceptance recorded as SENT.");

    const retry = await load(retryId);

    assert.equal(retry.status, "PENDING");
    assert.equal(retry.attempts, 1);
    assert.ok(retry.nextAttemptAt);

    console.log("PASS: Confirmed rejection schedules retry.");

    const uncertain = await load(uncertainId);

    assert.equal(uncertain.status, "FAILED");
    assert.equal(uncertain.nextAttemptAt, null);

    assert.equal(uncertain.lastError, "PROVIDER_TIMEOUT_UNCERTAIN");

    console.log("PASS: Uncertain delivery is not retried.");

    const cancelled = await load(noConsentId);

    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.attempts, 0);

    assert.equal(cancelled.cancellationReason, "CUSTOMER_CONSENT_WITHDRAWN");

    assert.equal(providerCalls.has(noConsentId), false);

    console.log("PASS: Missing consent prevents delivery.");

    const stuck = await load(stuckId);

    assert.equal(stuck.status, "FAILED");

    assert.equal(stuck.lastError, "PROCESSING_TIMEOUT_UNCERTAIN");

    assert.equal(providerCalls.has(stuckId), false);

    console.log("PASS: Stuck claim recovered safely.");

    const exhausted = await load(exhaustedId);

    assert.equal(exhausted.status, "FAILED");

    assert.equal(exhausted.lastError, "MAX_ATTEMPTS_EXHAUSTED");

    assert.equal(providerCalls.has(exhaustedId), false);

    console.log("PASS: Exhausted attempts prevented.");

    // Make the confirmed-safe retry due immediately.
    // Do not wait or change the system clock.

    await prisma.loyaltyNotification.update({
      where: { id: retryId },
      data: {
        nextAttemptAt: new Date(Date.now() - 1000),
      },
    });

    const second = await runLoyaltyNotificationDeliveryWorker(prisma);

    assert.equal(second.status, "completed");
    assert.equal(second.sent, 1);
    assert.equal(second.errors, 0);

    const retried = await load(retryId);

    assert.equal(retried.status, "SENT");
    assert.equal(retried.attempts, 2);

    assert.equal(providerCalls.get(retryId), 2);
    assert.equal(providerCalls.get(acceptedId), 1);
    assert.equal(providerCalls.get(uncertainId), 1);

    console.log("PASS: Safe retry accepted without duplicate sends.");

    console.log("\nAll delivery scenarios passed.");
  } finally {
    clearLocalNotificationDeliveryHandler();

    try {
      await prisma.$transaction([
        prisma.loyaltyNotification.deleteMany({
          where: {
            id: { in: fixtureIds },
            idempotencyKey: {
              startsWith: marker,
            },
          },
        }),

        prisma.loyaltyMember.update({
          where: { id: memberA.id },
          data: {
            whatsappConsent: memberA.whatsappConsent,

            whatsappConsentUpdatedAt: memberA.whatsappConsentUpdatedAt,
          },
        }),

        prisma.loyaltyProgram.update({
          where: { id: 1 },
          data: {
            whatsappNotificationsEnabled: program.whatsappNotificationsEnabled,
          },
        }),
      ]);

      console.log("Local fixtures removed.");
      console.log("Original settings and consent restored.");
    } catch (error) {
      console.error("LOCAL FIXTURE CLEANUP FAILED");
      throw error;
    }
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
