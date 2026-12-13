"use client";

type CheckoutSummaryProps = {
  servicesTotal: number;
  addonsTotal: number;
  subtotal: number;
  discount: number;
  loyaltyDiscount: number;
  finalTotal: number;
  electronicTip: number;
  totalTips: number;
  boldProcessingFee: number;
  amountDue: number;
  amountPaid: number;
  remainingBalance: number;
  overpayment: number;
  canCompleteCheckout: boolean;
  isSubmitting: boolean;
  onComplete: () => void;
  actionLabel?: string;
  submittingLabel?: string;
  readyLabel?: string;
  totalLabel?: string;
  showMobileAction?: boolean;
};

function formatMoney(amount: number) {
  return `$${amount.toLocaleString("es-CO")}`;
}

function SummaryLine({
  label,
  amount,
  deduction = false,
}: {
  label: string;
  amount: number;
  deduction?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 text-sm">
      <span className="text-neutral-600">{label}</span>

      <span
        className={`shrink-0 font-medium tabular-nums ${
          deduction ? "text-[#1F5A43]" : "text-black"
        }`}
      >
        {deduction ? "-" : ""}
        {formatMoney(amount)}
      </span>
    </div>
  );
}

export default function CheckoutSummary({
  servicesTotal,
  addonsTotal,
  subtotal,
  discount,
  loyaltyDiscount,
  finalTotal,
  electronicTip,
  totalTips,
  boldProcessingFee,
  amountDue,
  amountPaid,
  remainingBalance,
  overpayment,
  canCompleteCheckout,
  isSubmitting,
  onComplete,
  actionLabel = "Finalizar venta",
  submittingLabel = "Guardando venta...",
  readyLabel = "✓ Listo para finalizar la venta",
  totalLabel = "Total a cobrar al cliente",
  showMobileAction = false,
}: CheckoutSummaryProps) {
  // Cash tips are delivered directly and excluded from collection.
  const directTips = totalTips - electronicTip;

  // The customer-paid surcharge is separate from sale revenue.
  const customerTotal = amountDue + boldProcessingFee;

  return (
    <section
      aria-label="Resumen de venta"
      className="rounded-2xl border border-neutral-200 bg-white shadow-sm"
    >
      <div className="border-b border-neutral-200 p-4">
        <p className="text-xs font-semibold tracking-widest text-[#1F5A43]">
          TEFF BEAUTY SALON
        </p>

        <h2 className="mt-1 text-lg font-bold text-black">Resumen de venta</h2>
      </div>

      <div className="space-y-3 p-4">
        <SummaryLine label="Servicios" amount={servicesTotal} />

        {addonsTotal > 0 && (
          <SummaryLine label="Adicionales" amount={addonsTotal} />
        )}

        <SummaryLine label="Subtotal" amount={subtotal} />

        {discount > 0 && (
          <SummaryLine label="Descuento" amount={discount} deduction />
        )}

        {loyaltyDiscount > 0 && (
          <SummaryLine
            label="TEFF Rewards"
            amount={loyaltyDiscount}
            deduction
          />
        )}

        <div className="flex justify-between gap-3 border-t border-neutral-200 pt-3">
          <span className="font-semibold text-black">Total de la venta</span>

          <span className="font-bold text-black">
            {formatMoney(finalTotal)}
          </span>
        </div>

        {electronicTip > 0 && (
          <SummaryLine label="Propinas electrónicas" amount={electronicTip} />
        )}

        {boldProcessingFee > 0 && (
          <SummaryLine label="Recargo Bold" amount={boldProcessingFee} />
        )}

        <div className="rounded-xl bg-[#F0F4EE] p-4">
          <p className="text-sm font-medium text-[#254F3B]">{totalLabel}</p>

          <p className="mt-1 text-3xl font-bold tracking-tight text-[#1F5A43] tabular-nums">
            {formatMoney(customerTotal)}
          </p>
        </div>

        {directTips > 0 && (
          <div className="rounded-lg bg-neutral-100 p-3">
            <SummaryLine label="Propinas directas" amount={directTips} />

            <p className="mt-1 text-xs text-neutral-500">
              No incluidas en el cobro.
            </p>
          </div>
        )}

        <div className="space-y-2 border-t border-neutral-200 pt-3">
          <SummaryLine label="Pago asignado sin recargo" amount={amountPaid} />

          <div className="flex justify-between gap-3 text-sm">
            <span className="font-medium text-neutral-600">
              Saldo pendiente
            </span>

            <span
              className={`font-bold ${
                remainingBalance > 0 ? "text-amber-700" : "text-[#1F5A43]"
              }`}
            >
              {formatMoney(remainingBalance)}
            </span>
          </div>

          {overpayment > 0 && (
            <div className="flex justify-between gap-3 text-sm font-semibold text-red-700">
              <span>Pago excedido</span>
              <span>{formatMoney(overpayment)}</span>
            </div>
          )}
        </div>

        <p
          aria-live="polite"
          className={`text-center text-xs font-medium ${
            canCompleteCheckout ? "text-[#1F5A43]" : "text-neutral-500"
          }`}
        >
          {canCompleteCheckout
            ? readyLabel
            : "Revisa los datos y completa el pago"}
        </p>

        <button
          type="button"
          onClick={onComplete}
          disabled={!canCompleteCheckout || isSubmitting}
          className={`min-h-12 w-full rounded-xl bg-[#1F5A43] px-4 py-3 text-sm font-semibold text-white hover:bg-[#174632] disabled:cursor-not-allowed disabled:opacity-40 ${
            showMobileAction ? "block" : "hidden lg:block"
          }`}
        >
          {isSubmitting
            ? submittingLabel
            : `${actionLabel} · ${formatMoney(customerTotal)}`}
        </button>
      </div>
    </section>
  );
}
