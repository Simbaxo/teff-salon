import { auth } from "@/auth";
import { redirect } from "next/navigation";
import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";
import { getTeffToday } from "@/lib/datetime";
import { money } from "@/lib/sales/report";
import { selection } from "@/lib/admin/summary";
import {
  loadBookingAnalytics,
  marketingChannelLabels,
  type MarketingChannel,
  type MarketingRow,
} from "@/lib/marketing/booking-analytics";
import { PeriodPicker, panel } from "../OverviewControls";

function summarize(rows: MarketingRow[]) {
  return rows.reduce(
    (total, row) => ({
      bookings: total.bookings + row.bookings,
      completed: total.completed + row.completed,
      salesCount: total.salesCount + row.salesCount,
      revenue: total.revenue + row.revenue,
    }),
    {
      bookings: 0,
      completed: 0,
      salesCount: 0,
      revenue: 0,
    },
  );
}

function isOnline(channel: MarketingChannel) {
  return channel !== "INTERNAL" && channel !== "HISTORICAL";
}

function MarketingMetric({
  label,
  value,
  previous,
  currency = false,
  featured = false,
}: {
  label: string;
  value: number;
  previous: number;
  currency?: boolean;
  featured?: boolean;
}) {
  const format = (amount: number) =>
    currency ? money(amount) : amount.toLocaleString("es-CO");

  return (
    <div
      className={`min-w-0 rounded-2xl border p-4 shadow-sm sm:p-5 ${
        featured
          ? "border-[#164632] bg-[#164632] text-white"
          : "border-neutral-200 bg-white"
      }`}
    >
      <p className="text-sm font-semibold">{label}</p>

      <p className="mt-2 break-words text-xl font-bold tracking-tight tabular-nums sm:text-3xl">
        {format(value)}
      </p>

      <p
        className={`mt-2 text-xs ${
          featured ? "text-[#E5C780]" : "text-neutral-500"
        }`}
      >
        Período anterior: {format(previous)}
      </p>
    </div>
  );
}

export default async function MarketingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = (await auth())?.user;

  if (user?.role !== "OWNER") {
    redirect("/login");
  }

  const today = getTeffToday();
  const value = selection(today, await searchParams);

  const rows = await loadBookingAnalytics(value.current, value.previous);

  const current = rows.filter((row) => row.period === "current");
  const previous = rows.filter((row) => row.period === "previous");

  const online = current.filter((row) => isOnline(row.channel));
  const previousOnline = previous.filter((row) => isOnline(row.channel));

  const onlineTotals = summarize(online);
  const previousTotals = summarize(previousOnline);

  const currentTotal = summarize(current);

  const internal =
    current.find((row) => row.channel === "INTERNAL")?.bookings ?? 0;

  const historical =
    current.find((row) => row.channel === "HISTORICAL")?.bookings ?? 0;

  const identifiedBookings = online
    .filter(
      (row) =>
        row.channel !== "DIRECT_OR_UNKNOWN" &&
        row.channel !== "WEB_UNATTRIBUTED",
    )
    .reduce((total, row) => total + row.bookings, 0);

  const onlineShare = currentTotal.bookings
    ? Math.round((onlineTotals.bookings / currentTotal.bookings) * 100)
    : 0;

  const coverage = onlineTotals.bookings
    ? Math.round((identifiedBookings / onlineTotals.bookings) * 100)
    : 0;

  const averageTicket = onlineTotals.salesCount
    ? Math.round(onlineTotals.revenue / onlineTotals.salesCount)
    : 0;

  const previousTicket = previousTotals.salesCount
    ? Math.round(previousTotals.revenue / previousTotals.salesCount)
    : 0;

  const channels = (
    Object.keys(marketingChannelLabels) as MarketingChannel[]
  ).sort((a, b) => {
    if (isOnline(a) !== isOnline(b)) {
      return isOnline(a) ? -1 : 1;
    }

    const countA = current.find((row) => row.channel === a)?.bookings ?? 0;

    const countB = current.find((row) => row.channel === b)?.bookings ?? 0;

    return countB - countA;
  });

  return (
    <main className="min-h-screen bg-[#f5f6f4] p-3 text-neutral-900 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <InternalHeader userRole={user.role} userName={user.name} />

        <AdminNav userRole={user.role} />

        <section className="pt-3">
          <p className="mb-2 text-xs font-bold uppercase tracking-[.18em] text-[#205943]">
            TEFF · Administración
          </p>

          <PeriodPicker
            value={value}
            today={today}
            heading="Marketing"
            path="/admin/marketing"
          />
        </section>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MarketingMetric
            label="Reservas online"
            value={onlineTotals.bookings}
            previous={previousTotals.bookings}
            featured
          />

          <MarketingMetric
            label="Reservas con servicios completados"
            value={onlineTotals.completed}
            previous={previousTotals.completed}
          />

          <MarketingMetric
            label="Ventas netas online"
            value={onlineTotals.revenue}
            previous={previousTotals.revenue}
            currency
          />

          <MarketingMetric
            label="Ticket promedio online"
            value={averageTicket}
            previous={previousTicket}
            currency
          />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <section className={panel}>
            <h2 className="text-base font-bold">Distribución de reservas</h2>

            <div className="mt-4 h-3 overflow-hidden rounded-full bg-neutral-200">
              <div
                className="h-full rounded-full bg-[#205943]"
                style={{ width: `${onlineShare}%` }}
              />
            </div>

            <p className="mt-3 text-2xl font-bold text-[#205943]">
              {onlineShare}% online
            </p>

            <dl className="mt-4 space-y-2 text-sm">
              {[
                ["Online", onlineTotals.bookings],
                ["Registro interno", internal],
                ["Histórico sin origen", historical],
              ].map(([label, count]) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt className="text-neutral-600">{label}</dt>
                  <dd className="font-semibold tabular-nums">{count}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={panel}>
            <h2 className="text-base font-bold">Cobertura de atribución</h2>

            <p className="mt-4 text-3xl font-bold text-[#205943]">
              {coverage}%
            </p>

            <div className="mt-3 h-3 overflow-hidden rounded-full bg-neutral-200">
              <div
                className="h-full rounded-full bg-[#205943]"
                style={{ width: `${coverage}%` }}
              />
            </div>

            <p className="mt-3 text-sm text-neutral-600">
              {identifiedBookings} de {onlineTotals.bookings} reservas online
              tienen un canal identificado.
            </p>
          </section>
        </div>

        <section className={panel}>
          <h2 className="text-lg font-bold">Resultados por canal</h2>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-neutral-200 text-left text-xs text-neutral-500">
                  <th className="px-3 py-3">Canal</th>
                  <th className="px-3 py-3 text-right">Reservas</th>
                  <th className="px-3 py-3 text-right">Anterior</th>
                  <th className="px-3 py-3 text-right">Completadas</th>
                  <th className="px-3 py-3 text-right">Ventas</th>
                  <th className="px-3 py-3 text-right">Ingresos netos</th>
                  <th className="px-3 py-3 text-right">Ticket promedio</th>
                </tr>
              </thead>

              <tbody>
                {channels.map((channel) => {
                  const row = current.find((item) => item.channel === channel);

                  const prior = previous.find(
                    (item) => item.channel === channel,
                  );

                  return (
                    <tr
                      key={channel}
                      className="border-b border-neutral-100 last:border-0"
                    >
                      <td className="whitespace-nowrap px-3 py-4 font-semibold">
                        {marketingChannelLabels[channel]}
                      </td>

                      <td className="px-3 py-4 text-right font-bold tabular-nums">
                        {row?.bookings ?? 0}
                      </td>

                      <td className="px-3 py-4 text-right text-neutral-500">
                        {prior?.bookings ?? 0}
                      </td>

                      <td className="px-3 py-4 text-right tabular-nums">
                        {row?.completed ?? 0}
                      </td>

                      <td className="px-3 py-4 text-right tabular-nums">
                        {row?.salesCount ?? 0}
                      </td>

                      <td className="whitespace-nowrap px-3 py-4 text-right font-semibold tabular-nums">
                        {money(row?.revenue ?? 0)}
                      </td>

                      <td className="whitespace-nowrap px-3 py-4 text-right tabular-nums">
                        {money(row?.averageTicket ?? 0)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-neutral-200 bg-white p-4 text-xs leading-relaxed text-neutral-600">
          <p>
            Los períodos se calculan según la fecha de creación de cada reserva,
            en horario de Medellín. Las reservas completadas incluyen al menos
            un servicio completado.
          </p>

          <p className="mt-2">
            Las ventas corresponden a transacciones asociadas a esas reservas,
            después de devoluciones y sin propinas. Se excluyen ventas cuya
            atribución no es inequívoca. Los registros internos pueden incluir
            importaciones históricas.
          </p>

          <p className="mt-2">
            La atribución es estimada. Las reservas sin canal identificable
            permanecen como directas o desconocidas. Estos datos no representan
            una tasa de conversión de visitantes del sitio web.
          </p>
        </section>
      </div>
    </main>
  );
}
