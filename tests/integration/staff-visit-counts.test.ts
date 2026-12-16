import assert from "node:assert/strict";
import { homedir } from "node:os";
import { test } from "node:test";
import { countCustomerVisits } from "../../src/app/staff/reservation-tools";
import { getStaffCustomerVisitCounts } from "../../src/lib/appointments/staff-visit-counts";

test("database visit counts match existing staff visit grouping", async () => {
  const localDatabaseUrl =
    `postgresql://teff_local@localhost:5433/teff_rewards_history_test` +
    `?host=${homedir()}/.local/share/teff-postgres17&sslmode=disable`;

  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.DATABASE_URL, localDatabaseUrl);
  assert.notEqual(process.env.VERCEL, "1");

  const { prisma } = await import("../../src/lib/prisma");

  try {
    const identity = await prisma.$queryRaw<{ database: string }[]>`
      SELECT current_database() AS database
    `;

    assert.equal(identity[0]?.database, "teff_rewards_history_test");

    const appointments = await prisma.appointment.findMany({
      where: {
        status: {
          in: ["BOOKED", "REQUESTED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"],
        },
      },
      select: {
        id: true,
        date: true,
        bookingId: true,
        status: true,
        customer: {
          select: { id: true },
        },
        saleAppointments: {
          select: {
            sale: {
              select: {
                id: true,
                finalTotal: true,
              },
            },
          },
        },
      },
    });

    assert.ok(appointments.length > 0);

    const expected = countCustomerVisits(appointments);

    const actual = await getStaffCustomerVisitCounts(prisma, [
      ...expected.keys(),
    ]);

    assert.deepEqual(
      [...actual.entries()].sort(([a], [b]) => a - b),
      [...expected.entries()].sort(([a], [b]) => a - b),
    );

    assert.equal((await getStaffCustomerVisitCounts(prisma, [])).size, 0);

    const cutoff = new Date(
      Math.max(
        ...appointments.map((appointment) => appointment.date.getTime()),
      ),
    );

    const scopedAppointments = await prisma.appointment.findMany({
      where: {
        date: { gte: cutoff },
        status: {
          in: ["BOOKED", "REQUESTED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"],
        },
      },
      select: {
        id: true,
        customerId: true,
      },
    });

    const expectedScopedIds = appointments
      .filter((appointment) => appointment.date >= cutoff)
      .map((appointment) => appointment.id)
      .sort((a, b) => a - b);

    assert.ok(scopedAppointments.length > 0);

    assert.deepEqual(
      scopedAppointments
        .map((appointment) => appointment.id)
        .sort((a, b) => a - b),
      expectedScopedIds,
    );

    const scopedVisitCounts = await getStaffCustomerVisitCounts(
      prisma,
      scopedAppointments.map((appointment) => appointment.customerId),
    );

    for (const appointment of scopedAppointments) {
      assert.equal(
        scopedVisitCounts.get(appointment.customerId) ?? 0,
        expected.get(appointment.customerId) ?? 0,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
});
