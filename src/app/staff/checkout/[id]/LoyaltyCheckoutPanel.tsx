"use client";

export type CheckoutLoyaltyReward = {
  rewardId: number;
  discountPercent: number;
  maximumDiscount: number;
  minimumPurchase: number;
  discountAmount: number;
  protectedCommissionBaseAmount: number;
};

export type CheckoutLoyaltyPreview =
  | {
      available: false;
      reason: string;
      message: string;
    }
  | {
      available: true;
      programStatus: "ACTIVE" | "PAUSED" | "DRAFT";

      progress: {
        availableStamps: number;
        requiredStamps: number;
        remainingStamps: number;
        availableRewards: number;
      };

      canEarnStamps: boolean;
      minimumQualifyingPurchase: number;
      purchaseMeetsMinimum: boolean;
      nextRewardDiscountPercent: number;
      requiresOwnerReview: boolean;

      reward: CheckoutLoyaltyReward | null;

      rewardUnavailableReason: string | null;
      rewardUnavailableMessage: string | null;

      subtotal: number;
      regularDiscountTotal: number;
    };

type Props = {
  preview: CheckoutLoyaltyPreview | null;
  loading: boolean;
  error: string;
  applied: boolean;
  disabled: boolean;
  onApply: () => void;
  onRemove: () => void;
  onRefresh: () => void;
};

function money(amount: number): string {
  return `$${amount.toLocaleString("es-CO")}`;
}

export default function LoyaltyCheckoutPanel({
  preview,
  loading,
  error,
  applied,
  disabled,
  onApply,
  onRemove,
  onRefresh,
}: Props) {
  const balance = preview?.available === true ? preview : null;

  const reward = balance?.reward ?? null;

  const netPurchase = balance
    ? balance.subtotal -
      balance.regularDiscountTotal -
      (applied ? (reward?.discountAmount ?? 0) : 0)
    : 0;

  const meetsMinimum =
    balance !== null && netPurchase >= balance.minimumQualifyingPurchase;

  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-[#D6DDCF] bg-[#F7F8F3]">
      <div className="flex items-center justify-between bg-[#254F3B] px-4 py-4">
        <div>
          <p className="text-lg font-semibold tracking-wide text-[#E8D3A0]">
            TEFF Rewards
          </p>

          <p className="text-xs text-white/80">Programa de fidelización</p>
        </div>

        <span className="text-2xl">🎁</span>
      </div>

      <div className="space-y-4 p-4">
        {loading && (
          <p className="text-sm text-neutral-600" role="status">
            Consultando recompensas...
          </p>
        )}

        {error && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-sm text-amber-900">{error}</p>

            <button
              type="button"
              disabled={disabled || loading}
              onClick={onRefresh}
              className="mt-2 text-sm font-semibold text-[#254F3B] underline disabled:opacity-50"
            >
              Volver a consultar
            </button>
          </div>
        )}

        {!loading && !error && preview?.available === false && (
          <div className="rounded-xl bg-white p-3">
            <p className="text-sm font-medium text-neutral-700">
              {preview.reason === "MEMBER_NOT_FOUND"
                ? "Cliente aún no inscrito"
                : preview.message}
            </p>

            {preview.reason === "MEMBER_NOT_FOUND" && (
              <p className="mt-1 text-xs text-neutral-500">
                Inscribe al cliente para que pueda disfrutar de los beneficios
                de TEFF Rewards.
              </p>
            )}
          </div>
        )}

        {!loading && !error && balance && (
          <>
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-[#254F3B]">
                Sellos acumulados
              </p>

              <p className="text-sm font-semibold text-[#254F3B]">
                {balance.progress.availableStamps} de{" "}
                {balance.progress.requiredStamps}
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-3 py-2">
              {Array.from(
                {
                  length: Math.min(balance.progress.requiredStamps, 20),
                },
                (_, index) => {
                  const filled = index < balance.progress.availableStamps;

                  return (
                    <div
                      key={index}
                      className={`flex h-11 w-11 items-center justify-center rounded-full border text-lg font-semibold ${
                        filled
                          ? "border-[#254F3B] bg-[#254F3B] text-[#E8D3A0]"
                          : "border-[#BAC6B9] bg-white text-neutral-400"
                      }`}
                    >
                      {filled ? "✓" : "✧"}
                    </div>
                  );
                },
              )}
            </div>

            <p className="text-center text-sm text-neutral-600">
              {balance.progress.remainingStamps > 0
                ? `Faltan ${balance.progress.remainingStamps} sellos para tu próxima recompensa.`
                : "Progreso completado."}
            </p>

            {balance.programStatus === "PAUSED" && (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                Programa pausado. Las recompensas existentes siguen disponibles.
              </p>
            )}

            {balance.requiresOwnerReview && (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                Algunos beneficios requieren revisión administrativa.
              </p>
            )}

            {reward ? (
              <div className="rounded-xl border border-[#D6DDCF] bg-white p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#687D67]">
                  Recompensa disponible
                </p>

                <p className="mt-2 text-2xl font-bold text-[#254F3B]">
                  {reward.discountPercent}% de descuento
                </p>

                <p className="mt-1 text-sm text-neutral-600">
                  Hasta {money(reward.maximumDiscount)}
                </p>

                <p className="text-sm text-neutral-600">
                  Compra mínima: {money(reward.minimumPurchase)}
                </p>

                <div className="mt-4 flex items-center justify-between border-t border-neutral-100 pt-3">
                  <span className="text-sm text-neutral-600">
                    Descuento en esta compra
                  </span>

                  <span className="font-semibold text-[#254F3B]">
                    {money(reward.discountAmount)}
                  </span>
                </div>

                {reward.protectedCommissionBaseAmount > 0 && (
                  <p className="mt-2 text-xs font-medium text-[#254F3B]">
                    ✓ Comisión de la técnica protegida.
                  </p>
                )}

                <button
                  type="button"
                  disabled={disabled}
                  onClick={applied ? onRemove : onApply}
                  className={`mt-4 w-full rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50 ${
                    applied
                      ? "border border-[#254F3B] bg-white text-[#254F3B]"
                      : "bg-[#254F3B] text-white"
                  }`}
                >
                  {applied ? "Quitar recompensa" : "Aplicar recompensa"}
                </button>

                {applied && (
                  <p className="mt-2 text-center text-xs font-medium text-[#254F3B]">
                    ✓ Recompensa aplicada al cobro
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl bg-white p-3">
                <p className="text-sm text-neutral-600">
                  {balance.rewardUnavailableMessage ||
                    "No hay recompensas disponibles para esta compra."}
                </p>
              </div>
            )}

            {balance.canEarnStamps && (
              <div className="rounded-xl border border-[#D6DDCF] bg-white p-3">
                <p className="text-sm font-semibold text-[#254F3B]">
                  {meetsMinimum
                    ? "Compra con mínimo alcanzado"
                    : "Compra por debajo del mínimo"}
                </p>

                <p className="mt-1 text-xs text-neutral-600">
                  {meetsMinimum
                    ? "El sello se confirmará al finalizar la venta, sujeto a las reglas del programa."
                    : `Compra mínima después de descuentos: ${money(
                        balance.minimumQualifyingPurchase,
                      )}.`}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
