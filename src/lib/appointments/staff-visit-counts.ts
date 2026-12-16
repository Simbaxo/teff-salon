import { Prisma, type PrismaClient } from "@/generated/prisma/client";

export async function getStaffCustomerVisitCounts(
  prisma: Pick<PrismaClient, "$queryRaw">,
  customerIds: number[],
): Promise<Map<number, number>> {
  const ids = [...new Set(customerIds)];

  if (ids.length === 0) {
    return new Map();
  }

  const rows = await prisma.$queryRaw<
    { customerId: number; completedVisits: number }[]
  >`
    SELECT
      a."customerId",
      COUNT(DISTINCT CASE
        WHEN sa."saleId" IS NOT NULL THEN 'sale:' || sa."saleId"
        WHEN a."bookingId" IS NOT NULL THEN 'booking:' || a."bookingId"
        ELSE 'appointment:' || a.id
      END)::int AS "completedVisits"
    FROM "Appointment" a
    LEFT JOIN "SaleAppointment" sa
      ON sa."appointmentId" = a.id
    WHERE a.status = 'COMPLETED'
      AND a."customerId" IN (${Prisma.join(ids)})
    GROUP BY a."customerId"
  `;

  return new Map(
    rows.map(({ customerId, completedVisits }) => [
      customerId,
      completedVisits,
    ]),
  );
}
