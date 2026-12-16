import assert from "node:assert/strict";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type {
  BookingSource,
  BookingAcquisitionChannel,
} from "../../src/generated/prisma/enums";

test("marketing reports correctly attribute bookings, sales and refunds", async () => {
  const expectedUrl =
    "postgresql://teff_local@localhost:5433/teff_rewards_history_test" +
    `?host=${homedir()}/.local/share/teff-postgres17&sslmode=disable`;

  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.DATABASE_URL, expectedUrl);
  assert.notEqual(process.env.VERCEL, "1");

  const { prisma } = await import("../../src/lib/prisma");
  const { loadBookingAnalytics } =
    await import("../../src/lib/marketing/booking-analytics");

  const marker = `teff-marketing-test-${randomUUID()}`;
  const rollback = new Error("MARKETING_TEST_ROLLBACK");

  try {
    const identity = await prisma.$queryRaw<
      { database: string; username: string }[]
    >`
      SELECT
        current_database() AS database,
        current_user AS username
    `;

    assert.equal(identity[0]?.database, "teff_rewards_history_test");
    assert.equal(identity[0]?.username, "teff_local");

    await assert.rejects(
      prisma.$transaction(async (tx) => {
        const customer = await tx.customer.create({
          data: { name: marker },
        });

        const employee = await tx.employee.create({
          data: { name: marker, active: true },
        });

        const owner = await tx.user.create({
          data: {
            name: marker,
            email: `${marker}@example.invalid`,
            passwordHash: "test-only",
            role: "OWNER",
            active: false,
          },
        });

        async function booking(
          source: BookingSource | null,
          channel: BookingAcquisitionChannel | null,
          createdAt: string,
        ) {
          return tx.booking.create({
            data: {
              customerId: customer.id,
              date: new Date("2099-07-11T00:00:00Z"),
              createdAt: new Date(createdAt),
              source,
              acquisitionChannel: channel,
            },
          });
        }

        async function appointment(
          bookingId: number,
          status: string,
          startTime = "10:00",
        ) {
          return tx.appointment.create({
            data: {
              bookingId,
              customerId: customer.id,
              employeeId: employee.id,
              date: new Date("2099-07-11T00:00:00Z"),
              startTime,
              duration: 60,
              status,
            },
          });
        }

        const paid = await booking(
          "WEB",
          "GOOGLE_MAPS",
          "2099-07-11T05:00:00Z",
        );

        const serviceA = await appointment(paid.id, "COMPLETED");
        const serviceB = await appointment(paid.id, "COMPLETED", "11:00");

        const sale = await tx.sale.create({
          data: {
            subtotal: 100000,
            finalTotal: 100000,
            saleAppointments: {
              create: [
                { appointmentId: serviceA.id },
                { appointmentId: serviceB.id },
              ],
            },
          },
        });

        const refundTimestamp = new Date();

        const refundRequest = await tx.saleRefundRequest.create({
          data: {
            saleId: sale.id,
            requestedAmount: 20000,
            approvedAmount: 20000,
            reason: marker,
            status: "COMPLETED",
            requestedByUserId: owner.id,
            requestedAt: refundTimestamp,
            decidedByUserId: owner.id,
            decidedAt: refundTimestamp,
            idempotencyKey: `${marker}-request`,
          },
        });

        await tx.saleRefund.create({
          data: {
            saleId: sale.id,
            requestId: refundRequest.id,
            originalSaleTotal: 100000,
            previouslyRefundedAmount: 0,
            refundedAmount: 20000,
            cumulativeRefundedAmount: 20000,
            remainingSaleAmount: 80000,
            reason: marker,
            evidenceType: "MANUAL_VERIFIED",
            evidenceReference: marker,
            refundedAt: refundTimestamp,
            recordedAt: refundTimestamp,
            recordedByUserId: owner.id,
            idempotencyKey: `${marker}-refund`,
          },
        });

        const unpaid = await booking(
          "WEB",
          "GOOGLE_MAPS",
          "2099-07-11T12:00:00Z",
        );

        await appointment(unpaid.id, "BOOKED");

        const previous = await booking(
          "WEB",
          "GOOGLE_SEARCH",
          "2099-07-11T04:59:59.999Z",
        );

        await appointment(previous.id, "BOOKED");

        const instagram = await booking(
          "WEB",
          "INSTAGRAM",
          "2099-07-11T15:00:00Z",
        );

        const outside = await booking(
          "WEB",
          "WHATSAPP",
          "2099-07-12T05:00:00Z",
        );

        const instagramAppointment = await appointment(
          instagram.id,
          "COMPLETED",
        );

        const outsideAppointment = await appointment(outside.id, "COMPLETED");

        // This sale spans two bookings and cannot safely
        // be assigned in full to either acquisition channel.
        await tx.sale.create({
          data: {
            subtotal: 120000,
            finalTotal: 120000,
            saleAppointments: {
              create: [
                { appointmentId: instagramAppointment.id },
                { appointmentId: outsideAppointment.id },
              ],
            },
          },
        });

        await booking("WEB", null, "2099-07-11T16:00:00Z");
        await booking("INTERNAL", null, "2099-07-11T17:00:00Z");
        await booking(null, null, "2099-07-11T18:00:00Z");

        const rows = await loadBookingAnalytics(
          { from: "2099-07-11", to: "2099-07-11" },
          { from: "2099-07-10", to: "2099-07-10" },
          tx,
        );

        const find = (period: string, channel: string) =>
          rows.find((row) => row.period === period && row.channel === channel);

        // Multiple appointments and repeated sale links
        // must not inflate bookings or revenue.
        assert.deepEqual(find("current", "GOOGLE_MAPS"), {
          period: "current",
          channel: "GOOGLE_MAPS",
          bookings: 2,
          completed: 1,
          salesCount: 1,
          revenue: 80000,
          averageTicket: 80000,
        });

        // Cross-booking sales are excluded from attribution.
        assert.equal(find("current", "INSTAGRAM")?.bookings, 1);
        assert.equal(find("current", "INSTAGRAM")?.completed, 1);
        assert.equal(find("current", "INSTAGRAM")?.revenue, 0);
        assert.equal(find("current", "INSTAGRAM")?.salesCount, 0);

        // Medellín midnight separates the reporting periods.
        assert.equal(find("previous", "GOOGLE_SEARCH")?.bookings, 1);
        assert.equal(find("current", "GOOGLE_SEARCH"), undefined);
        assert.equal(find("current", "WHATSAPP"), undefined);

        // Preserve distinct unattributed booking categories.
        assert.equal(find("current", "WEB_UNATTRIBUTED")?.bookings, 1);
        assert.equal(find("current", "INTERNAL")?.bookings, 1);
        assert.equal(find("current", "HISTORICAL")?.bookings, 1);

        throw rollback;
      }),
      (error) => error === rollback,
    );

    assert.equal(await prisma.customer.count({ where: { name: marker } }), 0);
  } finally {
    await prisma.$disconnect();
  }
});
