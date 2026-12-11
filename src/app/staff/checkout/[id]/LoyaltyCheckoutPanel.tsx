"use client";

import Image from "next/image";
import Link from "next/link";

import {
  Gift,
  CheckCircle,
  Info,
  AlertCircle,
  RefreshCw,
  X,
  Check,
  UserPlus,
} from "lucide-react";

export type CheckoutLoyaltyReward = {
  rewardId: number;
  rewardType: string;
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
  return `$${amount.toLocaleString("es-CO")} COP`;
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

  const rewardDiscount = applied && reward ? reward.discountAmount : 0;

  const netPurchase = balance
    ? balance.subtotal - balance.regularDiscountTotal - rewardDiscount
    : 0;

  const meetsMinimum =
    balance !== null && netPurchase >= balance.minimumQualifyingPurchase;

  const progressPercent = balance
    ? Math.min(
        100,
        Math.max(
          0,
          (balance.progress.availableStamps /
            Math.max(1, balance.progress.requiredStamps)) *
            100,
        ),
      )
    : 0;

  const hasRegularDiscount = (balance?.regularDiscountTotal ?? 0) > 0;

  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-[#D6DDCF] bg-[#FAF9F5] text-neutral-900">
      {/* Branded header */}
      <div className="flex items-center justify-between gap-3 bg-[#254F3B] px-4 py-4">
        <div>
          <p className="text-lg font-semibold tracking-wide text-[#E8D3A0]">
            TEFF Rewards
          </p>

          <p className="mt-1 text-xs text-white/80">Programa de fidelización</p>
        </div>

        <Image
          src="/images/brand/teff-emblem-gold.png"
          alt=""
          width={42}
          height={42}
          className="h-10 w-10 shrink-0 object-contain"
        />
      </div>

      <div className="space-y-4 p-4">
        {/* Loading */}
        {loading && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-xl bg-white p-4 text-sm text-neutral-600"
          >
            <RefreshCw size={18} className="animate-spin text-[#254F3B]" />
            Consultando recompensas...
          </div>
        )}

        {/* Consultation error */}
        {error && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <div className="flex items-start gap-2">
              <AlertCircle
                size={18}
                className="mt-0.5 shrink-0 text-amber-800"
              />

              <p className="text-sm text-amber-900">{error}</p>
            </div>

            <button
              type="button"
              disabled={disabled || loading}
              onClick={onRefresh}
              className="mt-3 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[#254F3B] underline disabled:opacity-50"
            >
              <RefreshCw size={16} />
              Volver a consultar
            </button>
          </div>
        )}

        {/* Customer without membership */}
        {!loading && !error && preview?.available === false && (
          <div className="rounded-xl border border-[#D6DDCF] bg-white p-4">
            <div className="flex items-start gap-3">
              <UserPlus size={22} className="shrink-0 text-[#254F3B]" />

              <div className="min-w-0">
                <p className="text-sm font-medium text-neutral-800">
                  {preview.reason === "MEMBER_NOT_FOUND"
                    ? "Cliente aún no inscrito"
                    : preview.message}
                </p>

                {preview.reason === "MEMBER_NOT_FOUND" && (
                  <>
                    <p className="mt-2 text-xs leading-relaxed text-neutral-600">
                      Invita al cliente a inscribirse en TEFF Rewards desde su
                      propio celular.
                    </p>

                    <Link
                      href="/staff/customers"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-flex min-h-10 items-center text-sm font-medium text-[#254F3B] underline"
                    >
                      Consultar membresía
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Membership benefits */}
        {!loading && !error && balance && (
          <>
            {/* Stamp progress */}
            <div className="rounded-xl border border-[#D6DDCF] bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-[#254F3B]">
                  Sellos acumulados
                </p>

                <p className="text-xl font-semibold text-[#254F3B]">
                  {balance.progress.availableStamps}/
                  {balance.progress.requiredStamps}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                {Array.from(
                  {
                    length: Math.min(balance.progress.requiredStamps, 20),
                  },
                  (_, index) => {
                    const filled = index < balance.progress.availableStamps;

                    return (
                      <div
                        key={index}
                        role="img"
                        aria-label={`Sello ${index + 1}: ${
                          filled ? "acumulado" : "pendiente"
                        }`}
                        className={`flex h-10 w-10 items-center justify-center rounded-full border sm:h-11 sm:w-11 ${
                          filled
                            ? "border-[#BEAC82] bg-[#E8D3A0]"
                            : "border-[#C9D3C5] bg-white"
                        }`}
                      >
                        <Image
                          src="/images/brand/teff-emblem.png"
                          alt=""
                          width={28}
                          height={28}
                          className={`h-7 w-7 object-contain ${
                            filled ? "opacity-100" : "opacity-35"
                          }`}
                        />
                      </div>
                    );
                  },
                )}
              </div>

              <div
                role="progressbar"
                aria-label="Progreso de fidelidad"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.floor(progressPercent)}
                className="mt-4 h-1.5 overflow-hidden rounded-full bg-[#E0E6DC]"
              >
                <div
                  className="h-full rounded-full bg-[#254F3B] transition-all"
                  style={{
                    width: `${progressPercent}%`,
                  }}
                />
              </div>

              <p className="mt-3 text-center text-xs leading-relaxed text-neutral-600">
                {!balance.canEarnStamps
                  ? "La acumulación de sellos no está disponible actualmente."
                  : balance.progress.remainingStamps === 1
                    ? "Falta 1 sello para la próxima recompensa."
                    : balance.progress.remainingStamps > 0
                      ? `Faltan ${balance.progress.remainingStamps} sellos para la próxima recompensa.`
                      : "Progreso completado. Pendiente de confirmación."}
              </p>
            </div>

            {/* Program restrictions */}
            {balance.programStatus === "PAUSED" && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                <Info size={18} className="mt-0.5 shrink-0" />

                <p>
                  Programa pausado. Las recompensas existentes podrán utilizarse
                  si cumplen las condiciones.
                </p>
              </div>
            )}

            {balance.requiresOwnerReview && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />

                <p>Algunos beneficios requieren revisión administrativa.</p>
              </div>
            )}

            {/* Available rewards */}
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-[#254F3B]">
                Recompensas
              </h3>

              <span className="rounded-full bg-[#E8EDE3] px-3 py-1 text-xs font-medium text-[#254F3B]">
                {balance.progress.availableRewards}{" "}
                {balance.progress.availableRewards === 1
                  ? "disponible"
                  : "disponibles"}
              </span>
            </div>

            {/* Non-stacking notice */}
            <div className="flex items-start gap-2 text-xs leading-relaxed text-neutral-600">
              <Info size={16} className="mt-0.5 shrink-0 text-[#254F3B]" />

              <p>
                Las recompensas no son acumulables con otros descuentos o
                promociones.
              </p>
            </div>

            {reward ? (
              <article
                className={`rounded-xl border p-4 ${
                  applied
                    ? "border-[#254F3B] bg-[#F0F2E9]"
                    : "border-[#DDD0B3] bg-[#F3EBDD]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[#806330]">
                  <p className="text-xs font-medium uppercase tracking-wide">
                    {applied ? "Recompensa aplicada" : "Recompensa disponible"}
                  </p>

                  <Gift size={23} />
                </div>

                {(reward.rewardType === "BIRTHDAY" || reward.rewardType === "REFERRAL") && (
                  <p className="mt-2 text-sm font-semibold text-[#806330]">
                    {reward.rewardType === "BIRTHDAY" ? "Cumpleaños" : "Invitación"}
                  </p>
                )}
                <p className="mt-3 text-3xl font-semibold text-[#254F3B]">
                  {reward.discountPercent}%
                  <span className="ml-2 text-base font-medium">
                    de descuento
                  </span>
                </p>

                <p className="mt-2 text-sm text-neutral-700">
                  Hasta {money(reward.maximumDiscount)}
                </p>

                <p className="mt-1 text-sm text-neutral-700">
                  Compra mínima: {money(reward.minimumPurchase)}
                </p>

                <div className="mt-3 flex items-center gap-2 text-sm text-[#254F3B]">
                  <CheckCircle size={18} />
                  Compra elegible
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#DDD0B3] pt-3">
                  <span className="text-sm text-neutral-600">
                    Descuento en esta compra
                  </span>

                  <span className="text-right font-semibold text-[#254F3B]">
                    {money(reward.discountAmount)}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={disabled || (!applied && hasRegularDiscount)}
                  onClick={applied ? onRemove : onApply}
                  className={`mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50 ${
                    applied
                      ? "border border-[#254F3B] bg-white text-[#254F3B]"
                      : "bg-[#254F3B] text-white"
                  }`}
                >
                  {applied ? <X size={18} /> : <Check size={18} />}

                  {applied ? "Quitar recompensa" : "Aplicar recompensa"}
                </button>

                {applied && (
                  <div className="mt-3 flex items-center justify-center gap-2 text-xs font-medium text-[#254F3B]">
                    <CheckCircle size={16} />
                    Recompensa aplicada al cobro
                  </div>
                )}
              </article>
            ) : (
              <div className="rounded-xl border border-neutral-200 bg-white p-3">
                <p className="text-sm text-neutral-600">
                  {balance.rewardUnavailableMessage ||
                    "No hay recompensas disponibles para esta compra."}
                </p>
              </div>
            )}

            {/* Applied discount breakdown */}
            {applied && reward && (
              <div className="space-y-3 rounded-xl border border-[#D6DDCF] bg-white p-4">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-neutral-600">
                    Subtotal de servicios
                  </span>

                  <span className="font-medium">{money(balance.subtotal)}</span>
                </div>

                {hasRegularDiscount && (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-neutral-600">Descuento regular</span>

                    <span>−{money(balance.regularDiscountTotal)}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 text-sm text-[#254F3B]">
                  <span>Descuento TEFF Rewards</span>

                  <span className="font-semibold">
                    −{money(rewardDiscount)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-neutral-100 pt-3">
                  <span className="text-sm font-medium">
                    Servicios después de descuentos
                  </span>

                  <span className="text-lg font-semibold text-[#254F3B]">
                    {money(netPurchase)}
                  </span>
                </div>

                <p className="text-xs text-neutral-500">No incluye propinas.</p>
              </div>
            )}

            {/* Estimated stamp eligibility */}
            {balance.canEarnStamps && (
              <div
                className={`rounded-xl border p-3 ${
                  meetsMinimum
                    ? "border-[#D6DDCF] bg-white"
                    : "border-amber-200 bg-amber-50"
                }`}
              >
                <div className="flex items-start gap-3">
                  {meetsMinimum ? (
                    <CheckCircle
                      size={20}
                      className="mt-0.5 shrink-0 text-[#254F3B]"
                    />
                  ) : (
                    <Info
                      size={20}
                      className="mt-0.5 shrink-0 text-amber-800"
                    />
                  )}

                  <div>
                    <p
                      className={`text-sm font-semibold ${
                        meetsMinimum ? "text-[#254F3B]" : "text-amber-900"
                      }`}
                    >
                      {meetsMinimum
                        ? "Compra con mínimo alcanzado"
                        : "Compra por debajo del mínimo"}
                    </p>

                    <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                      {meetsMinimum
                        ? "El sello se confirmará al finalizar la venta, sujeto a las reglas del programa."
                        : `Compra mínima después de descuentos: ${money(
                            balance.minimumQualifyingPurchase,
                          )}.`}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
