import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { PrismaClient } from "../../../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

import { recordLoyaltyNotificationOutcome } from "../../../src/lib/loyalty/notification-delivery-outcome";

import { recordLoyaltyWaiaReceipt } from "../../../src/lib/loyalty/notification-waia-receipts";

// Strict local database isolation.
assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.TEFF_LOYALTY_WHATSAPP_SEND_ENABLED, "false");

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString);

const url = new URL(connectionString);

assert.equal(url.protocol, "postgresql:");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "5433");
assert.equal(url.username, "teff_local");
assert.equal(url.pathname, "/teff_rewards_history_test");
assert.equal(url.search, "?sslmode=disable");

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

const marker = `waia-receipt-test:${randomUUID()}`;
const fixtureIds: number[] = [];

async function main() {
  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  assert.equal(identity[0]?.database, "teff_rewards_history_test");

  const member = await prisma.loyaltyMember.findUniqueOrThrow({
    where: { id: 18 },
    include: { customer: true },
  });

  assert.ok(member.customer.name.includes("notification-test-"));
  assert.ok(member.verifiedPhone);

  async function createAcceptedFixture() {
    const now = new Date();
    const lockToken = randomUUID();
    const providerMessageId = `msg_${randomUUID()}`;

    const notification = await prisma.loyaltyNotification.create({
      data: {
        memberId: member.id,
        type: "WELCOME",
        channel: "WHATSAPP",
        status: "PROCESSING",
        title: "Prueba local WAIA",
        message: "Notificación sintética.",
        recipientPhone: member.verifiedPhone,
        idempotencyKey: `${marker}:${randomUUID()}`,
        scheduledFor: now,
        attempts: 1,
        maxAttempts: 3,
        lockedAt: now,
        lockToken,
      },
    });

    fixtureIds.push(notification.id);

    const outcome = await prisma.$transaction((tx) =>
      recordLoyaltyNotificationOutcome(tx, {
        notificationId: notification.id,
        memberId: member.id,
        lockToken,
        result: {
          accepted: true,
          providerMessageId,
        },
        now,
      }),
    );

    assert.equal(outcome.status, "ACCEPTED");

    return {
      id: notification.id,
      providerMessageId,
    };
  }

  function load(id: number) {
    return prisma.loyaltyNotification.findUniqueOrThrow({
      where: { id },
    });
  }

  async function receipt(providerMessageId: string, status: string) {
    return recordLoyaltyWaiaReceipt(prisma, {
      providerMessageId,
      status,
      occurredAt: new Date(),
    });
  }

  try {
    const fixture = await createAcceptedFixture();

    const accepted = await load(fixture.id);

    assert.equal(accepted.status, "ACCEPTED");
    assert.ok(accepted.acceptedAt);
    assert.equal(accepted.sentAt, null);
    assert.equal(accepted.deliveredAt, null);
    assert.equal(accepted.readAt, null);
    assert.equal(accepted.lockToken, null);
    assert.equal(accepted.nextAttemptAt, null);

    console.log("PASS: WAIA acceptance persisted correctly.");

    const sent = await receipt(fixture.providerMessageId, "sent");

    assert.equal(sent.updated, true);
    assert.equal((await load(fixture.id)).status, "SENT");
    assert.ok((await load(fixture.id)).sentAt);

    const delivered = await receipt(fixture.providerMessageId, "delivered");

    assert.equal(delivered.updated, true);
    assert.equal((await load(fixture.id)).status, "DELIVERED");
    assert.ok((await load(fixture.id)).deliveredAt);

    const read = await receipt(fixture.providerMessageId, "read");

    assert.equal(read.updated, true);
    assert.equal((await load(fixture.id)).status, "READ");
    assert.ok((await load(fixture.id)).readAt);

    console.log("PASS: SENT, DELIVERED and READ receipts.");

    // Repeated or older receipts cannot regress the status.
    for (const status of ["sent", "delivered", "read", "failed"]) {
      const result = await receipt(fixture.providerMessageId, status);

      assert.equal(result.matched, true);
      assert.equal(result.updated, false);
    }

    assert.equal((await load(fixture.id)).status, "READ");

    console.log("PASS: Duplicate and older receipts ignored.");

    // WAIA can report delivery without an earlier sent receipt.
    const outOfOrder = await createAcceptedFixture();

    await receipt(outOfOrder.providerMessageId, "delivered");

    const directDelivery = await load(outOfOrder.id);

    assert.equal(directDelivery.status, "DELIVERED");
    assert.equal(directDelivery.sentAt, null);
    assert.ok(directDelivery.deliveredAt);

    console.log("PASS: Forward receipt transitions supported.");

    // Terminal provider failures must not return to the queue.
    for (const status of ["failed", "held"]) {
      const failure = await createAcceptedFixture();

      await receipt(failure.providerMessageId, status);

      const record = await load(failure.id);

      assert.equal(record.status, "FAILED");
      assert.ok(record.acceptedAt);
      assert.equal(record.nextAttemptAt, null);

      assert.equal(
        record.lastError,
        status === "held" ? "WAIA_DELIVERY_HELD" : "WAIA_DELIVERY_FAILED",
      );
    }

    console.log("PASS: Failed and held messages remain terminal.");

    const unknown = await receipt(`msg_${randomUUID()}`, "sent");

    assert.deepEqual(unknown, {
      matched: false,
      updated: false,
    });

    console.log("PASS: Unknown receipts remain unmatched.");

    console.log("\nAll WAIA persistence scenarios passed.");
  } finally {
    await prisma.loyaltyNotification.deleteMany({
      where: {
        id: { in: fixtureIds },
        idempotencyKey: { startsWith: marker },
      },
    });

    console.log("Local fixtures removed.");
  }
}

main()
  .catch(() => {
    console.error("WAIA RECEIPT TEST FAILED");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
