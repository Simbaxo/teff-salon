import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";

async function main() {
  const url = URL.parse(process.env.DATABASE_URL ?? "");

  if (
    !url ||
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    url.port !== "55433" ||
    url.pathname !== "/teff_whatsapp_test" ||
    url.username !== "teff_whatsapp_test"
  ) {
    throw new Error("Expected the dedicated local WhatsApp test database.");
  }

  const testPhone = "+12025550101";
  const otherPhone = "+12025550102";
  const secret = "local-whatsapp-test-secret-never-use-in-production";

  process.env.CRON_SECRET = secret;
  process.env.TEFF_WHATSAPP_QUEUE_ENABLED = "true";
  process.env.TEFF_WHATSAPP_SENDING_ENABLED = "true";
  process.env.TEFF_WHATSAPP_SEND_MODE = "test";
  process.env.TEFF_WHATSAPP_TEST_RECIPIENT = testPhone;
  process.env.TEFF_WHATSAPP_SEND_NOT_BEFORE = new Date().toISOString();

  process.env.WAIA_API_KEY = `wc_live_${"a".repeat(40)}`;
  process.env.WAIA_CONNECTION_ID = `conn_${"a".repeat(32)}`;
  process.env.WAIA_TEMPLATE_CONFIRMATION = "teff_cita_confirmada";
  process.env.WAIA_TEMPLATE_REMINDER = "teff_cita_recordatorio";
  process.env.WAIA_TEMPLATE_CANCELLATION = "teff_cita_cancelada";
  process.env.WAIA_TEMPLATE_RESCHEDULE = "teff_cita_reprogramada";

  const providerMessageId = `msg_${randomUUID()}`;
  let sends = 0;
  const originalFetch = globalThis.fetch;

  // Intercept every fetch. This script never contacts WAIA.
  globalThis.fetch = async (input) => {
    assert.equal(String(input), "https://api.waiaconnect.com/v1/messages");
    sends++;
    return Response.json(
      { id: providerMessageId, status: "queued" },
      { status: 202 },
    );
  };

  const { prisma } = await import("../src/lib/prisma");

  try {
    const {
      queueInitialReservationWhatsApp,
      reconcileReservationWhatsAppSchedule,
    } = await import("../src/lib/whatsapp/queue");
    const { GET } = await import("../src/app/api/cron/whatsapp-send/route");

    const date = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    date.setUTCHours(0, 0, 0, 0);

    const employee = await prisma.employee.create({
      data: { name: "WhatsApp Test Technician" },
    });

    const service = await prisma.service.create({
      data: {
        nameEs: "Manicura de prueba",
        nameEn: "Test manicure",
        category: "Uñas",
        price: 60_000,
        estimatedDuration: 30,
      },
    });

    async function createBooking(phone: string, consent: boolean) {
      return prisma.$transaction(async (tx) => {
        const customer = await tx.customer.upsert({
          where: { phone },
          update: {},
          create: { name: "Cliente de prueba", phone },
        });

        const booking = await tx.booking.create({
          data: {
            customerId: customer.id,
            date,
            source: "WEB",
            whatsappConsentAt: consent ? new Date() : null,
            whatsappConsentPhone: consent ? phone : null,
          },
        });

        const appointments = [];
        for (const startTime of ["10:30", "10:00"]) {
          appointments.push(
            await tx.appointment.create({
              data: {
                bookingId: booking.id,
                customerId: customer.id,
                employeeId: employee.id,
                date,
                startTime,
                duration: 30,
                status: "BOOKED",
                appointmentServices: {
                  create: {
                    serviceId: service.id,
                    bookedPrice: 60_000,
                    bookedDuration: 30,
                  },
                },
              },
            }),
          );
        }

        await queueInitialReservationWhatsApp(tx, booking, appointments);
        return booking.id;
      });
    }

    const bookingId = await createBooking(testPhone, true);
    const noConsentId = await createBooking(testPhone, false);
    const otherBookingId = await createBooking(otherPhone, true);

    const queued = await prisma.whatsAppNotification.findMany({
      where: { bookingId },
    });

    assert.equal(queued.length, 2);
    const confirmation = queued.find(
      (job) => job.type === "BOOKING_CONFIRMATION",
    );
    const reminder = queued.find((job) => job.type === "APPOINTMENT_REMINDER");
    assert.ok(confirmation);
    assert.ok(reminder);
    assert.equal(confirmation.appointmentTime, "10:00");
    assert.equal(reminder.appointmentTime, "10:00");
    assert.equal(
      await prisma.whatsAppNotification.count({
        where: { bookingId: noConsentId },
      }),
      0,
    );

    const endpoint = "http://localhost/api/cron/whatsapp-send";
    assert.equal((await GET(new Request(endpoint))).status, 401);
    assert.equal(sends, 0);

    const response = await GET(
      new Request(endpoint, {
        headers: { authorization: `Bearer ${secret}` },
      }),
    );
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.equal(result.accepted, 1);
    assert.equal(sends, 1);

    const saved = await prisma.whatsAppNotification.findUniqueOrThrow({
      where: { id: confirmation.id },
    });

    assert.equal(saved.status, "ACCEPTED");
    assert.ok(saved.providerRequestId);
    assert.ok(saved.providerMessageId);
    assert.ok(saved.acceptedAt);
    assert.equal(saved.sentAt, null);
    assert.equal(saved.deliveredAt, null);

    const other = await prisma.whatsAppNotification.findFirstOrThrow({
      where: { bookingId: otherBookingId, type: "BOOKING_CONFIRMATION" },
    });
    assert.equal(other.status, "PENDING");

    const { POST } = await import("../src/app/api/webhooks/waia/route");
    const webhookSecret = `whsec_${randomUUID()}`;
    process.env.WAIA_WEBHOOK_SECRET = webhookSecret;

    const deliveredAt = new Date().toISOString();

    function receipt(
      status: "sent" | "delivered",
      signingSecret = webhookSecret,
      timestamp = Math.floor(Date.now() / 1000),
    ) {
      const body = JSON.stringify({
        type: "message.status",
        createdAt: deliveredAt,
        connection: { id: process.env.WAIA_CONNECTION_ID },
        data: {
          origin: "api",
          status,
          connectMessageId: providerMessageId,
          timestamp:
            status === "sent"
              ? new Date(Date.parse(deliveredAt) - 1000).toISOString()
              : deliveredAt,
        },
      });

      const signature = createHmac("sha256", signingSecret)
        .update(`${timestamp}.${body}`)
        .digest("hex");

      return new Request("http://localhost/api/webhooks/waia", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-connect-timestamp": String(timestamp),
          "x-connect-signature-256": `sha256=${signature}`,
        },
        body,
      });
    }

    assert.equal(
      (await POST(receipt("delivered", "wrong-secret"))).status,
      401,
    );
    assert.equal(
      (
        await POST(
          receipt(
            "delivered",
            webhookSecret,
            Math.floor(Date.now() / 1000) - 360,
          ),
        )
      ).status,
      401,
    );
    assert.equal((await POST(receipt("delivered"))).status, 204);
    assert.equal((await POST(receipt("sent"))).status, 204);

    const delivered = await prisma.whatsAppNotification.findUniqueOrThrow({
      where: { id: confirmation.id },
    });
    assert.equal(delivered.status, "DELIVERED");
    assert.equal(delivered.deliveredAt?.toISOString(), deliveredAt);
    const changedBookingId = await createBooking(testPhone, true);

    await prisma.$transaction(async (tx) => {
      await tx.appointment.updateMany({
        where: { bookingId: changedBookingId, startTime: "10:00" },
        data: { status: "CANCELLED" },
      });

      const booking = await tx.booking.findUniqueOrThrow({
        where: { id: changedBookingId },
        include: { appointments: true },
      });

      await reconcileReservationWhatsAppSchedule(
        tx,
        booking,
        booking.appointments,
      );
    });

    const changedJobs = await prisma.whatsAppNotification.findMany({
      where: { bookingId: changedBookingId },
    });

    const pendingJobs = changedJobs.filter((job) => job.status === "PENDING");
    assert.equal(pendingJobs.length, 2);
    assert.equal(
      pendingJobs.find((job) => job.type === "BOOKING_CONFIRMATION")
        ?.appointmentTime,
      "10:30",
    );
    assert.equal(
      pendingJobs.find((job) => job.type === "APPOINTMENT_REMINDER")
        ?.appointmentTime,
      "10:30",
    );
    assert.ok(
      changedJobs.some(
        (job) =>
          job.type === "APPOINTMENT_REMINDER" &&
          job.appointmentTime === "10:00" &&
          job.status === "CANCELLED",
      ),
    );

    console.log(
      "PASS: cancelling the first service moves both pending messages.",
    );

    console.log(
      "PASS: queue, acceptance, webhook signatures, and receipt ordering.",
    );
  } finally {
    globalThis.fetch = originalFetch;
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
