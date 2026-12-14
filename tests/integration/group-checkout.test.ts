import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { Session } from "next-auth";

import { getSafeLocalTestDatabaseUrl } from "../helpers/local-test-database";

test("group checkout rolls back both sales on failure and records one Bold fee", async () => {
  getSafeLocalTestDatabaseUrl();
  const { prisma } = await import("../../src/lib/prisma");
  const { completeGroupCheckout } =
    await import("../../src/lib/checkout/complete-group-checkout");

  const marker = `group-checkout-${randomUUID()}`;
  const session: Session = {
    user: { id: "1", role: "OWNER", employeeId: null },
    expires: "2099-12-31T00:00:00.000Z",
  };

  try {
    const { service, employee, visits } = await prisma.$transaction(
      async (tx) => {
        const employee = await tx.employee.create({
          data: { name: marker, active: true },
        });
        const service = await tx.service.create({
          data: {
            nameEs: marker,
            nameEn: marker,
            category: "TEST",
            price: 60_000,
            estimatedDuration: 60,
          },
        });

        const visits: { appointmentId: number; customerId: number }[] = [];
        for (const startTime of ["10:00", "11:00"]) {
          const customer = await tx.customer.create({
            data: { name: `${marker}-${startTime}` },
          });
          const appointment = await tx.appointment.create({
            data: {
              customerId: customer.id,
              employeeId: employee.id,
              date: new Date("2099-01-05T00:00:00.000Z"),
              startTime,
              duration: 60,
              status: "CHECKED_IN",
              appointmentServices: {
                create: {
                  serviceId: service.id,
                  bookedPrice: 60_000,
                  bookedDuration: 60,
                },
              },
            },
          });
          visits.push({
            appointmentId: appointment.id,
            customerId: customer.id,
          });
        }
        return { service, employee, visits };
      },
    );

    const appointmentIds = visits.map((visit) => visit.appointmentId);
    const appointmentFilter = { id: { in: appointmentIds } };
    const saleLinksFilter = { appointmentId: { in: appointmentIds } };

    const submit = (secondAmount: number) =>
      completeGroupCheckout(
        async () => ({
          visits: appointmentIds.map((appointmentId, index) => ({
            appointmentId,
            appointmentIds: [appointmentId],
            serviceIds: [service.id],
            servicePrices: [{ serviceId: service.id, price: 60_000 }],
            addonIds: [],
            addonPrices: [],
            discountTotal: 0,
            payments: [
              {
                paymentMethod: "BOLD",
                amount: index === 0 ? 60_000 : secondAmount,
              },
            ],
            tips: [],
          })),
        }),
        session,
      );

    try {
      const groupsBefore = await prisma.groupPayment.count();
      const rejected = await submit(59_000);
      assert.equal(rejected.status, 400);
      const rejection = await rejected.json();
      assert.equal(rejection.appointmentId, appointmentIds[1]);
      assert.equal(
        rejection.error,
        "Payment total does not match amount due",
      );
      assert.equal(await prisma.groupPayment.count(), groupsBefore);
      assert.equal(
        await prisma.saleAppointment.count({ where: saleLinksFilter }),
        0,
      );
      assert.equal(
        await prisma.appointment.count({
          where: { ...appointmentFilter, status: "CHECKED_IN" },
        }),
        2,
      );

      const accepted = await submit(60_000);
      const result = await accepted.json();
      assert.equal(accepted.status, 201, JSON.stringify(result));
      assert.equal(result.boldProcessingFee, 6_000);

      const group = await prisma.groupPayment.findUniqueOrThrow({
        where: { id: result.groupPaymentId },
        include: {
          sales: {
            orderBy: { id: "asc" },
            include: { payments: true, saleAppointments: true },
          },
        },
      });

      assert.deepEqual(
        group.sales.map((sale) => ({
          appointmentIds: sale.saleAppointments.map(
            (link) => link.appointmentId,
          ),
          total: sale.finalTotal,
          payments: sale.payments.map(
            ({ paymentMethod, amount, processingFee }) => ({
              paymentMethod,
              amount,
              processingFee,
            }),
          ),
        })),
        appointmentIds.map((appointmentId) => ({
          appointmentIds: [appointmentId],
          total: 60_000,
          payments: [
            { paymentMethod: "BOLD", amount: 60_000, processingFee: 3_000 },
          ],
        })),
      );
    } finally {
      // Remove only records linked to the appointments created by this test.
      await prisma.$transaction(async (tx) => {
        const links = await tx.saleAppointment.findMany({
          where: saleLinksFilter,
          include: { sale: { select: { groupPaymentId: true } } },
        });
        const saleIds = links.map((link) => link.saleId);
        const groupIds = links.flatMap(({ sale }) =>
          sale.groupPaymentId ? [sale.groupPaymentId] : [],
        );
        const saleFilter = { saleId: { in: saleIds } };

        await tx.tip.deleteMany({ where: saleFilter });
        await tx.commission.deleteMany({ where: saleFilter });
        await tx.payment.deleteMany({ where: saleFilter });
        await tx.saleLineItem.deleteMany({ where: saleFilter });
        await tx.saleAppointment.deleteMany({ where: saleLinksFilter });
        await tx.sale.deleteMany({ where: { id: { in: saleIds } } });
        await tx.groupPayment.deleteMany({ where: { id: { in: groupIds } } });
        await tx.appointmentService.deleteMany({ where: saleLinksFilter });
        await tx.appointment.deleteMany({ where: appointmentFilter });
        await tx.customer.deleteMany({
          where: { id: { in: visits.map((visit) => visit.customerId) } },
        });
        await tx.employee.delete({ where: { id: employee.id } });
        await tx.service.delete({ where: { id: service.id } });
      });
    }
  } finally {
    await prisma.$disconnect();
  }
});
