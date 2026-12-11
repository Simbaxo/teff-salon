import {
  Wallet,
  ShieldCheck,
  AlertTriangle,
  CheckCircle,
  Coins,
  Receipt,
} from "lucide-react";

import type { OwnerRewardsFinancials } from "@/lib/loyalty/owner-rewards-financials";

type Props = {
  financials: OwnerRewardsFinancials;

  recorded: {
    discountsGranted: number;
    eligibleSubtotal: number;
    finalEligibleAmount: number;
  };
};

function money(value: number) {
  return `$${value.toLocaleString("es-CO")}`;
}

function percentage(value: number) {
  return (
    value.toLocaleString("es-CO", {
      maximumFractionDigits: 1,
    }) + "%"
  );
}

function FinancialRow({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: number;
  emphasis?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-neutral-600">{label}</span>

      <span
        className={`shrink-0 font-semibold ${
          emphasis ? "text-[#254F3B]" : "text-neutral-900"
        }`}
      >
        {money(value)}
      </span>
    </div>
  );
}

export default function RewardsFinancials({ financials, recorded }: Props) {
  const {
    totals,
    byType,
    exceptions,
    reconciliationRate,
    averageDiscount,
    reversedRedemptions,
    reversedDiscounts,
    refundedRedemptions,
    refundedDiscounts,
    unquantifiedProtectedRedemptions,
  } = financials;

  const discountTotal = totals.discounts;

  const allocationMatches =
    totals.teffCost + totals.technicianCost + totals.unreconciledDiscounts ===
    discountTotal;

  const fullyReconciled =
    totals.redemptions > 0 &&
    totals.unreconciledRedemptions === 0 &&
    totals.reviewRedemptions === 0 &&
    allocationMatches;

  const hasExceptions =
    totals.unreconciledRedemptions > 0 ||
    totals.reviewRedemptions > 0 ||
    !allocationMatches;

  const allocation = [
    {
      label: "TEFF",
      amount: totals.teffCost,
      color: "#254F3B",
    },
    {
      label: "Técnicas",
      amount: totals.technicianCost,
      color: "#C8AA6E",
    },
    {
      label: "Sin conciliar",
      amount: totals.unreconciledDiscounts,
      color: "#A3A3A3",
    },
  ];

  const metrics = [
    {
      label: "Subtotal elegible",
      amount: recorded.eligibleSubtotal,
      Icon: Receipt,
      note: "Antes de descuentos",
    },
    {
      label: "Descuentos otorgados",
      amount: recorded.discountsGranted,
      Icon: Wallet,
      note: "Redenciones completadas sin devolución",
    },
    {
      label: "Importe después de descuentos",
      amount: recorded.finalEligibleAmount,
      Icon: Coins,
      note: "Importe elegible",
    },
    {
      label: "Costo asumido por TEFF",
      amount: totals.teffCost,
      Icon: ShieldCheck,
      note: "Operaciones conciliadas",
    },
  ];

  const rewardTypes = [
    { label: "Bienvenida", data: byType.WELCOME },
    { label: "Fidelidad", data: byType.VISIT_MILESTONE },
    { label: "Cumpleaños", data: byType.BIRTHDAY },
    { label: "Referidos", data: byType.REFERRAL },
    ...(byType.MANUAL.redemptions
      ? [{ label: "Manuales", data: byType.MANUAL }]
      : []),
  ];

  return (
    <div className="space-y-5">
      {/* Primary financial metrics */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="flex items-center gap-3">
          <Wallet size={24} className="text-[#254F3B]" />

          <h2 className="text-lg font-semibold text-[#254F3B]">
            Impacto financiero
          </h2>
        </div>

        <p className="mt-2 text-sm text-neutral-500">
          Durante el período seleccionado.
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3">
          {metrics.map((item) => (
            <article
              key={item.label}
              className="min-w-0 rounded-xl bg-[#F0F2E9] p-4"
            >
              <item.Icon size={22} className="text-[#254F3B]" />

              <p className="mt-3 text-xs leading-relaxed text-[#254F3B] sm:text-sm">
                {item.label}
              </p>

              <p className="mt-2 break-words text-xl font-semibold text-[#254F3B] sm:text-2xl">
                {money(item.amount)}
              </p>

              <p className="mt-2 text-xs text-neutral-500">{item.note}</p>
            </article>
          ))}
        </div>

        <p className="mt-4 text-xs leading-relaxed text-neutral-500">
          Los importes elegibles corresponden a redenciones completadas sin devolución. Los
          costos asignados incluyen únicamente operaciones financieramente
          conciliadas.
        </p>
      </section>

      {/* Discount funding allocation */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">
          Distribución del descuento
        </h2>

        <p className="mt-2 text-sm text-neutral-500">
          Distribución según las comisiones registradas en cada venta.
        </p>

        <div className="mt-6 space-y-4">
          <FinancialRow
            label="Descuentos sujetos a conciliación"
            value={discountTotal}
          />

          <FinancialRow
            label="Costo asumido por TEFF"
            value={totals.teffCost}
            emphasis
          />

          <FinancialRow
            label="Costo asumido por técnicas"
            value={totals.technicianCost}
          />

          {totals.unreconciledDiscounts > 0 && (
            <FinancialRow
              label="Pendiente de conciliación"
              value={totals.unreconciledDiscounts}
            />
          )}
        </div>

        {discountTotal > 0 && allocationMatches && (
          <>
            <div
              role="img"
              aria-label="Distribución de los descuentos entre TEFF, técnicas y valores sin conciliar"
              className="mt-6 flex h-5 overflow-hidden rounded-full bg-neutral-100"
            >
              {allocation.map((item) => (
                <div
                  key={item.label}
                  style={{
                    width: `${(item.amount / discountTotal) * 100}%`,

                    backgroundColor: item.color,
                  }}
                  title={`${item.label}: ${money(item.amount)}`}
                />
              ))}
            </div>

            <div className="mt-4 flex flex-wrap justify-between gap-4">
              {allocation
                .filter((item) => item.amount > 0)
                .map((item) => (
                  <div key={item.label} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-sm"
                        style={{
                          backgroundColor: item.color,
                        }}
                      />

                      <span className="text-xs text-neutral-600">
                        {item.label}
                      </span>
                    </div>

                    <p className="font-semibold">{money(item.amount)}</p>

                    <p className="text-xs text-neutral-500">
                      {percentage((item.amount / discountTotal) * 100)}
                    </p>
                  </div>
                ))}
            </div>
          </>
        )}

        <div className="mt-6 flex justify-between gap-3 border-t border-neutral-200 pt-4 text-sm">
          <span className="text-neutral-600">Descuento promedio</span>

          <span className="font-semibold">
            {averageDiscount === null ? "—" : money(averageDiscount)}
          </span>
        </div>
      </section>

      {/* Reward type cost breakdown */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">
          Costo por tipo de recompensa
        </h2>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[490px] text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-xs text-neutral-500">
                <th className="pb-3 pr-4 text-left font-medium">Tipo</th>

                <th className="px-2 pb-3 text-right font-medium">Descuento</th>

                <th className="px-2 pb-3 text-right font-medium">TEFF</th>

                <th className="pb-3 pl-2 text-right font-medium">Técnicas</th>
              </tr>
            </thead>

            <tbody>
              {rewardTypes.map(({ label, data }) => (
                <tr key={label} className="border-b border-neutral-100">
                  <td className="py-4 pr-4">
                    <p className="font-medium">{label}</p>

                    <p className="mt-1 text-xs text-neutral-500">
                      {data.redemptions} usos
                    </p>

                    {data.unreconciledDiscounts > 0 && (
                      <p className="mt-1 text-xs text-amber-800">
                        {money(data.unreconciledDiscounts)} sin conciliar
                      </p>
                    )}
                  </td>

                  <td className="px-2 text-right">{money(data.discounts)}</td>

                  <td className="px-2 text-right font-medium text-[#254F3B]">
                    {money(data.teffCost)}
                  </td>

                  <td className="pl-2 text-right">
                    {money(data.technicianCost)}
                  </td>
                </tr>
              ))}

              <tr className="font-semibold">
                <td className="pt-4">Total</td>

                <td className="px-2 pt-4 text-right">
                  {money(totals.discounts)}
                </td>

                <td className="px-2 pt-4 text-right text-[#254F3B]">
                  {money(totals.teffCost)}
                </td>

                <td className="pl-2 pt-4 text-right">
                  {money(totals.technicianCost)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-neutral-500">
          Bienvenida comparte el descuento según las tasas de comisión
          registradas. En fidelidad, cumpleaños y referidos, TEFF asume el
          descuento y protege la comisión de las técnicas.
        </p>
      </section>

      {/* Commission protection */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="flex items-center gap-3">
          <ShieldCheck size={23} className="text-[#254F3B]" />

          <h2 className="text-lg font-semibold text-[#254F3B]">
            Comisiones y protección
          </h2>
        </div>

        <div className="mt-5 space-y-4">
          <FinancialRow
            label="Comisiones generadas"
            value={totals.actualCommission}
          />

          <FinancialRow
            label="Base de comisión protegida"
            value={totals.protectedCommissionBase}
          />

          <FinancialRow
            label={
              unquantifiedProtectedRedemptions > 0
                ? "Comisión preservada cuantificada"
                : "Comisión preservada"
            }
            value={totals.protectedCommissionAmount}
            emphasis
          />

          <div className="border-t border-neutral-200 pt-4">
            <FinancialRow
              label="Ingreso retenido por TEFF"
              value={totals.retainedRevenue}
              emphasis
            />
          </div>
        </div>

        {unquantifiedProtectedRedemptions > 0 && (
          <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
            Hay {unquantifiedProtectedRedemptions} redenciones con múltiples
            técnicas cuya comisión preservada no se ha cuantificado
            individualmente.
          </p>
        )}

        <p className="mt-4 text-xs leading-relaxed text-neutral-500">
          Solo incluye ventas con recompensas financieramente conciliadas. El
          ingreso retenido corresponde al total final de dichas ventas menos las
          comisiones. No representa utilidad neta.
        </p>
      </section>

      {/* Reconciliation status */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="flex items-center gap-3">
          {hasExceptions ? (
            <AlertTriangle size={23} className="text-amber-700" />
          ) : (
            <CheckCircle size={23} className="text-[#254F3B]" />
          )}

          <h2 className="text-lg font-semibold text-[#254F3B]">
            Conciliación financiera
          </h2>
        </div>

        <div
          className={`mt-5 rounded-xl p-4 ${
            hasExceptions
              ? "bg-amber-50 text-amber-900"
              : "bg-[#F0F2E9] text-[#254F3B]"
          }`}
        >
          <p className="text-sm font-medium">
            {fullyReconciled
              ? "Operaciones conciliadas"
              : hasExceptions
                ? "Existen operaciones pendientes"
                : "Sin operaciones para conciliar"}
          </p>

          <p className="mt-2 text-3xl font-semibold">
            {reconciliationRate === null ? "—" : percentage(reconciliationRate)}
          </p>

          <p className="mt-2 text-xs">
            {totals.reconciledRedemptions} de {totals.redemptions} redenciones
            sujetas a conciliación.
          </p>
        </div>

        <div className="mt-5 space-y-4">
          <FinancialRow
            label="Descuentos conciliados"
            value={totals.reconciledDiscounts}
          />

          <FinancialRow
            label="Descuentos sin conciliar"
            value={totals.unreconciledDiscounts}
          />

          <FinancialRow
            label={`En revisión (${totals.reviewRedemptions})`}
            value={totals.reviewDiscounts}
          />

          <FinancialRow
            label={`Redenciones revertidas (${reversedRedemptions})`}
            value={reversedDiscounts}
          />
          {refundedRedemptions > 0 && (
            <FinancialRow
              label={`Descuentos originales en ventas con devolución (${refundedRedemptions})`}
              value={refundedDiscounts}
            />
          )}
        </div>

        {exceptions.length > 0 && (
          <details className="mt-5 rounded-xl border border-neutral-200 p-4">
            <summary className="cursor-pointer text-sm font-medium text-[#254F3B]">
              Consultar operaciones pendientes
            </summary>

            <div className="mt-4 divide-y divide-neutral-100">
              {exceptions.map((item) => (
                <div key={item.redemptionId} className="py-3 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium">Venta #{item.saleId}</span>

                    <span className="font-semibold">
                      {money(item.discount)}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-neutral-500">
                    Redención #{item.redemptionId}
                  </p>

                  <p className="mt-2 text-xs text-amber-800">{item.reason}</p>
                </div>
              ))}
            </div>

            {totals.unreconciledRedemptions + totals.reviewRedemptions >
              exceptions.length && (
              <p className="mt-3 text-xs text-neutral-500">
                Se muestran las primeras 20 operaciones pendientes.
              </p>
            )}
          </details>
        )}

        <p className="mt-5 text-xs leading-relaxed text-neutral-500">
          El costo conciliado excluye las ventas con devolución, las
          redenciones en revisión y las revertidas.
        </p>
      </section>
    </div>
  );
}
