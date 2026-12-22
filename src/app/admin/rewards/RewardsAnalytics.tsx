import { Users, Repeat, ChartPie, ShoppingBag, TrendingUp } from "lucide-react";

import type {
  OwnerRewardsAnalytics,
  RewardUtilization,
} from "@/lib/loyalty/owner-rewards-analytics";

type Props = {
  analytics: OwnerRewardsAnalytics;
};

function formatNumber(value: number) {
  return value.toLocaleString("es-CO");
}

function formatPercentage(value: number | null) {
  return value === null ? "—" : `${value}%`;
}

const granularityLabels = {
  hour: "por hora",
  day: "por día",
  week: "por semana",
  month: "por mes",
};

function RewardProgress({
  label,
  data,
  color,
}: {
  label: string;
  data: RewardUtilization;
  color: string;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium">{label}</p>

        <p className="text-lg font-semibold">
          {formatPercentage(data.percentage)}
        </p>
      </div>

      <div
        className="h-3 overflow-hidden rounded-full bg-neutral-100"
        role="img"
        aria-label={`${data.redeemed} de ${data.issued} recompensas utilizadas`}
      >
        <div
          className="h-full rounded-full"
          style={{
            width: `${Math.min(data.percentage ?? 0, 100)}%`,

            backgroundColor: color,
          }}
        />
      </div>

      <p className="text-xs text-neutral-500">
        {formatNumber(data.redeemed)} de {formatNumber(data.issued)} utilizadas
      </p>
    </div>
  );
}

export default function RewardsAnalytics({ analytics }: Props) {
  const { growth, enrollmentSources, participation, utilization } = analytics;

  const enrollmentTotal = enrollmentSources.reduce((sum, row) => sum + row.count, 0);
  const maximum = Math.max(1, ...growth.buckets.map((bucket) => bucket.count));

  const chartWidth = Math.max(280, growth.buckets.length * 55);

  return (
    <>
      {/* Membership growth */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="flex items-center gap-3">
          <TrendingUp size={23} className="text-[#254F3B]" />

          <h2 className="text-lg font-semibold text-[#254F3B]">
            Crecimiento de membresías
          </h2>
        </div>

        <p className="mt-2 text-sm text-neutral-500">
          Nuevas inscripciones {granularityLabels[growth.granularity]}
        </p>

        {growth.total === 0 ? (
          <div className="my-5 rounded-xl bg-neutral-50 px-4 py-8 text-center text-sm text-neutral-500">
            No se registraron nuevas inscripciones durante este período.
          </div>
        ) : (
          <div className="mt-6 overflow-x-auto pb-2">
            <div
              className="flex items-stretch gap-2"
              style={{
                minWidth: `${chartWidth}px`,
              }}
            >
              {growth.buckets.map((bucket, index) => (
                <div
                  key={bucket.start.toISOString()}
                  className="flex min-w-0 flex-1 flex-col items-center"
                >
                  <div className="flex h-40 w-full flex-col justify-end">
                    <div className="mb-2 text-center text-xs font-semibold text-[#254F3B]">
                      {bucket.count}
                    </div>

                    <div
                      className={`mx-auto w-full max-w-12 rounded-t-md ${
                        index === growth.buckets.length - 1
                          ? "bg-[#C8AA6E]"
                          : "bg-[#254F3B]"
                      }`}
                      style={{
                        height: `${
                          bucket.count === 0
                            ? 2
                            : (bucket.count / maximum) * 115
                        }px`,
                      }}
                      title={`${bucket.label}: ${bucket.count} inscripciones`}
                      role="img"
                      aria-label={`${bucket.label}: ${bucket.count} inscripciones`}
                    />
                  </div>

                  <p className="mt-3 text-center text-[10px] leading-relaxed text-neutral-500">
                    {bucket.label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-neutral-200 pt-4">
          <span className="text-sm text-neutral-600">
            Total de nuevas inscripciones
          </span>

          <span className="text-xl font-semibold text-[#254F3B]">
            {formatNumber(growth.total)}
          </span>
        </div>
      </section>

      {/* Enrollment attribution */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">
          Origen de inscripciones
        </h2>
        <p className="mt-2 text-sm text-neutral-500">
          Nuevos miembros por canal durante el período seleccionado.
        </p>
        {enrollmentSources.length === 0 ? (
          <p className="mt-5 rounded-xl bg-neutral-50 p-4 text-sm text-neutral-500">
            Sin inscripciones durante este período.
          </p>
        ) : (
          <div className="mt-5 space-y-4">
            {enrollmentSources.map((row) => {
              const percent = enrollmentTotal
                ? Math.round((row.count / enrollmentTotal) * 100)
                : 0;
              return (
                <div key={row.source ?? "unattributed"} className="space-y-2">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span>{row.label}</span>
                    <span className="font-semibold tabular-nums">{formatNumber(row.count)} · {percent}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-neutral-100" aria-hidden="true">
                    <div className="h-full rounded-full bg-[#254F3B]" style={{ width: `${Math.min(percent, 100)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-4 text-xs text-neutral-500">
          Sin atribución incluye inscripciones previas y clientes que no autorizaron esta medición.
        </p>
      </section>

      {/* Participation and repeat purchases */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">
          Participación y fidelización
        </h2>

        <p className="mt-2 text-sm text-neutral-500">
          Actividad de miembros durante el período seleccionado.
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3">
          {[
            {
              label: "Miembros con compras",

              value: formatNumber(participation.participatingMembers),

              Icon: Users,
            },

            {
              label: "Clientes recurrentes",

              value: formatNumber(participation.returningMembers),

              Icon: Repeat,
            },

            {
              label: "Tasa de participación",

              value: formatPercentage(participation.participationRate),

              Icon: ChartPie,
            },

            {
              label: "Compras por participante",

              value:
                participation.averagePurchases === null
                  ? "—"
                  : participation.averagePurchases.toLocaleString("es-CO", {
                      maximumFractionDigits: 1,
                      minimumFractionDigits: 1,
                    }),

              Icon: ShoppingBag,
            },
          ].map((item) => (
            <div
              key={item.label}
              className="min-w-0 rounded-xl bg-[#F0F2E9] p-4"
            >
              <item.Icon size={22} className="text-[#254F3B]" />

              <p className="mt-3 text-2xl font-semibold text-[#254F3B]">
                {item.value}
              </p>

              <p className="mt-2 text-xs leading-relaxed text-[#254F3B] sm:text-sm">
                {item.label}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-5 space-y-3 border-t border-neutral-200 pt-4 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-neutral-600">
              Miembros inscritos al cierre
            </span>

            <span className="font-semibold">
              {formatNumber(participation.enrolledMembers)}
            </span>
          </div>

          <div className="flex justify-between gap-3">
            <span className="text-neutral-600">Tasa de recompra</span>

            <span className="font-semibold text-[#254F3B]">
              {formatPercentage(participation.repeatPurchaseRate)}
            </span>
          </div>
        </div>

        <details className="mt-4 text-xs leading-relaxed text-neutral-500">
          <summary className="cursor-pointer font-medium text-[#254F3B]">
            ¿Cómo se calculan estos indicadores?
          </summary>

          <div className="mt-3 space-y-2">
            <p>
              Participación: miembros con al menos una compra elegible divididos
              entre los miembros inscritos al cierre del período.
            </p>

            <p>
              Clientes recurrentes: miembros con compras elegibles en dos o más
              días diferentes.
            </p>

            <p>
              Tasa de recompra: clientes recurrentes divididos entre miembros
              participantes.
            </p>

            <p>
              No incluye compras anteriores a la inscripción ni compras
              revertidas.
            </p>
          </div>
        </details>
      </section>

      {/* Cohort-based reward utilization */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">
          Uso de recompensas
        </h2>

        <p className="mt-2 text-sm text-neutral-500">
          Recompensas emitidas durante el período y utilizadas hasta la fecha.
        </p>

        <div className="mt-6 space-y-6">
          <RewardProgress
            label="Bienvenida"
            data={utilization.welcome}
            color="#254F3B"
          />

          <RewardProgress
            label="Fidelidad"
            data={utilization.milestone}
            color="#C8AA6E"
          />

          <RewardProgress label="Cumpleaños" data={utilization.birthday} color="#254F3B" />
          <RewardProgress label="Referidos" data={utilization.referral} color="#C8AA6E" />
        </div>

        <p className="mt-5 border-t border-neutral-200 pt-4 text-xs leading-relaxed text-neutral-500">
          Cada recompensa se cuenta una sola vez. Solo se incluyen redenciones
          completadas y no revertidas. Un guion indica que no se emitieron
          recompensas de ese tipo.
        </p>
      </section>
    </>
  );
}
