import { prisma } from "@/lib/prisma";
import { addTeffDays, getTeffDayStart } from "@/lib/datetime";
import type { BookingAcquisitionChannel } from "@/generated/prisma/enums";
import type { Range } from "@/lib/admin/summary";

export type MarketingChannel =
  | BookingAcquisitionChannel
  | "INTERNAL"
  | "HISTORICAL"
  | "WEB_UNATTRIBUTED";

export const marketingChannelLabels: Record<MarketingChannel, string> = {
  GOOGLE_SEARCH: "Google Search",
  GOOGLE_MAPS: "Google Maps",
  INSTAGRAM: "Instagram",
  WHATSAPP: "WhatsApp",
  QR_CODE: "Código QR",
  OTHER_SEARCH: "Otros buscadores",
  OTHER_SOCIAL: "Otras redes sociales",
  OTHER_REFERRAL: "Otros sitios web",
  DIRECT_OR_UNKNOWN: "Directo / desconocido",
  WEB_UNATTRIBUTED: "Online sin atribución",
  INTERNAL: "Registro interno",
  HISTORICAL: "Histórico sin origen",
};

type RawMarketingRow = {
  period: "current" | "previous";
  channel: MarketingChannel;
  bookings: number;
  completed: number;
  salesCount: number;
  revenue: bigint;
};

export type MarketingRow = Omit<RawMarketingRow, "revenue"> & {
  revenue: number;
  averageTicket: number;
};

export async function loadBookingAnalytics(
  current: Range,
  previous: Range,
  db: Pick<typeof prisma, "$queryRaw"> = prisma,
): Promise<MarketingRow[]> {
  const currentStart = getTeffDayStart(current.from);
  const previousStart = getTeffDayStart(previous.from);
  const end = getTeffDayStart(addTeffDays(current.to, 1));

  const rows = await db.$queryRaw<RawMarketingRow[]>`
    WITH scoped_bookings AS (
      SELECT
        b.id,
        CASE
          WHEN b."createdAt" >= ${currentStart} THEN 'current'
          ELSE 'previous'
        END AS period,
        CASE
          WHEN b.source = 'INTERNAL' THEN 'INTERNAL'
          WHEN b.source = 'WEB' THEN
            COALESCE(
              b."acquisitionChannel"::text,
              'WEB_UNATTRIBUTED'
            )
          ELSE 'HISTORICAL'
        END AS channel
      FROM "Booking" b
      WHERE b."createdAt" >= ${previousStart}
        AND b."createdAt" < ${end}
    ),
    booking_completion AS (
      SELECT
        b.id,
        COALESCE(
          BOOL_OR(a.status = 'COMPLETED'),
          false
        ) AS completed
      FROM scoped_bookings b
      LEFT JOIN "Appointment" a
        ON a."bookingId" = b.id
      GROUP BY b.id
    ),
    candidate_sales AS (
      SELECT DISTINCT sa."saleId"
      FROM scoped_bookings b
      JOIN "Appointment" a
        ON a."bookingId" = b.id
      JOIN "SaleAppointment" sa
        ON sa."appointmentId" = a.id
    ),
    sale_ownership AS (
      SELECT
        sa."saleId",
        MIN(a."bookingId") AS booking_id
      FROM candidate_sales cs
      JOIN "SaleAppointment" sa
        ON sa."saleId" = cs."saleId"
      JOIN "Appointment" a
        ON a.id = sa."appointmentId"
      GROUP BY sa."saleId"
      HAVING COUNT(DISTINCT a."bookingId") = 1
        AND BOOL_AND(a."bookingId" IS NOT NULL)
    ),
    sale_values AS (
      SELECT
        so.booking_id,
        s.id AS sale_id,
        GREATEST(
          s."finalTotal"::bigint -
          COALESCE(SUM(r."refundedAmount"), 0),
          0
        ) AS revenue
      FROM sale_ownership so
      JOIN "Sale" s
        ON s.id = so."saleId"
      LEFT JOIN "SaleRefund" r
        ON r."saleId" = s.id
      GROUP BY so.booking_id, s.id, s."finalTotal"
    ),
    booking_sales AS (
      SELECT
        booking_id,
        COUNT(*)::int AS sales_count,
        SUM(revenue)::bigint AS revenue
      FROM sale_values
      GROUP BY booking_id
    )
    SELECT
      b.period,
      b.channel,
      COUNT(*)::int AS bookings,
      COUNT(*) FILTER (
        WHERE bc.completed
      )::int AS completed,
      COALESCE(SUM(bs.sales_count), 0)::int AS "salesCount",
      COALESCE(SUM(bs.revenue), 0)::bigint AS revenue
    FROM scoped_bookings b
    LEFT JOIN booking_completion bc
      ON bc.id = b.id
    LEFT JOIN booking_sales bs
      ON bs.booking_id = b.id
    GROUP BY b.period, b.channel
    ORDER BY b.period, bookings DESC, b.channel
  `;

  return rows.map((row) => {
    const revenue = Number(row.revenue);

    return {
      ...row,
      revenue,
      averageTicket:
        row.salesCount > 0 ? Math.round(revenue / row.salesCount) : 0,
    };
  });
}
