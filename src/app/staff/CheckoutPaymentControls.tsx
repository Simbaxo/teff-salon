"use client";

import { Banknote, CreditCard, Smartphone, Layers } from "lucide-react";
import MoneyInput from "@/components/MoneyInput";

export type CheckoutPaymentMethod = "CASH" | "BOLD" | "TRANSFER";

export type CheckoutPaymentMode = CheckoutPaymentMethod | "MIXED" | null;

export type CheckoutPaymentAmounts = Record<CheckoutPaymentMethod, number>;

type Props = {
  paymentMode: CheckoutPaymentMode;
  payments: CheckoutPaymentAmounts;
  remainingBalance: number;
  boldProcessingFee: number;
  boldCustomerCharge: number;
  showBoldCharge?: boolean;
  disabled?: boolean;
  validationErrors?: string[];

  onSelectMode: (mode: Exclude<CheckoutPaymentMode, null>) => void;

  onUpdatePayment: (method: CheckoutPaymentMethod, amount: number) => void;

  onClearPayments: () => void;
};

const PAYMENT_METHODS = [
  {
    id: "CASH",
    label: "Efectivo",
    icon: Banknote,
  },
  {
    id: "BOLD",
    label: "Bold / Tarjeta",
    icon: CreditCard,
  },
  {
    id: "TRANSFER",
    label: "Transferencia",
    icon: Smartphone,
  },
] as const;

const PAYMENT_MODES = [
  ...PAYMENT_METHODS,
  {
    id: "MIXED",
    label: "Pago mixto",
    icon: Layers,
  },
] as const;

function formatMoney(amount: number) {
  return `$${amount.toLocaleString("es-CO")}`;
}

export default function CheckoutPaymentControls({
  paymentMode,
  payments,
  remainingBalance,
  boldProcessingFee,
  boldCustomerCharge,
  showBoldCharge = true,
  disabled = false,
  validationErrors = [],
  onSelectMode,
  onUpdatePayment,
  onClearPayments,
}: Props) {
  return (
    <section aria-label="Método de pago" className="space-y-4">
      <h3 className="font-semibold text-black">Método de pago</h3>

      {/* One-tap payment method selection. */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {PAYMENT_MODES.map((method) => {
          const isSelected = paymentMode === method.id;
          const Icon = method.icon;

          return (
            <button
              key={method.id}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              onClick={() => onSelectMode(method.id)}
              className={`flex min-h-24 min-w-0 flex-col items-center justify-center gap-2 rounded-xl border-2 p-3 text-center transition-colors ${
                isSelected
                  ? "border-[#1F5A43] bg-[#F0F4EE] text-[#1F5A43]"
                  : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400"
              } disabled:opacity-50`}
            >
              <Icon size={25} aria-hidden="true" />

              <span className="break-words text-sm font-semibold">
                {method.label}
              </span>

              {isSelected && (
                <span className="text-xs font-medium">✓ Seleccionado</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Allow independent allocation across all payment methods. */}
      {paymentMode === "MIXED" && (
        <div className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
          <p className="font-semibold text-black">Distribuir pago</p>

          <p className="text-xs text-neutral-500">
            Registra el valor correspondiente a cada método, sin incluir el
            recargo Bold.
          </p>

          {PAYMENT_METHODS.map((method) => (
            <div key={method.id}>
              <p className="text-sm font-medium text-black">{method.label}</p>

              <div className="mt-1 flex items-center gap-2">
                <MoneyInput
                  value={payments[method.id]}
                  onChange={(amount) => {
                    if (
                      !disabled &&
                      Number.isSafeInteger(amount) &&
                      amount >= 0
                    ) {
                      onUpdatePayment(method.id, amount);
                    }
                  }}
                  min={0}
                  step={1}
                  showCopHint={false}
                  aria-label={method.label}
                  className="min-h-12 w-full min-w-0 rounded-lg border border-neutral-300 px-3 text-black"
                />

                <button
                  type="button"
                  disabled={disabled || remainingBalance <= 0}
                  onClick={() =>
                    onUpdatePayment(
                      method.id,
                      payments[method.id] + remainingBalance,
                    )
                  }
                  className="min-h-12 shrink-0 rounded-lg border border-[#1F5A43] px-3 text-xs font-semibold text-[#1F5A43] disabled:opacity-40"
                >
                  Restante
                </button>
              </div>
            </div>
          ))}

          <button
            type="button"
            disabled={disabled}
            onClick={onClearPayments}
            className="text-sm font-semibold text-neutral-600 disabled:opacity-40"
          >
            Limpiar valores
          </button>
        </div>
      )}

      {/* Display the amount allocated to a single payment method. */}
      {paymentMode !== null && paymentMode !== "MIXED" && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 p-4">
          <span className="text-sm font-medium text-black">Valor asignado</span>

          <span className="text-lg font-bold tabular-nums text-[#1F5A43]">
            {formatMoney(payments[paymentMode])}
          </span>
        </div>
      )}

      {/* Bold surcharge remains separate from sale revenue. */}
      {showBoldCharge && payments.BOLD > 0 && (
        <div className="space-y-2 rounded-xl border border-[#D6DDCF] bg-[#F0F4EE] p-4 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-neutral-600">Valor asignado a Bold</span>

            <span className="font-semibold text-black">
              {formatMoney(payments.BOLD)}
            </span>
          </div>

          <div className="flex justify-between gap-3">
            <span className="text-neutral-600">Recargo Bold</span>

            <span className="font-semibold text-black">
              +{formatMoney(boldProcessingFee)}
            </span>
          </div>

          <div className="flex justify-between gap-3 border-t border-[#D6DDCF] pt-3">
            <span className="font-semibold text-black">Total en datáfono</span>

            <span className="text-lg font-bold text-[#1F5A43]">
              {formatMoney(boldCustomerCharge)}
            </span>
          </div>
        </div>
      )}

      {/* Display payment-method validation errors. */}
      {validationErrors.length > 0 && (
        <div
          role="alert"
          className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4"
        >
          <p className="text-sm font-semibold text-amber-900">
            Revisa la distribución del pago
          </p>

          {validationErrors.map((error) => (
            <p key={error} className="text-sm text-amber-800">
              {error}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
