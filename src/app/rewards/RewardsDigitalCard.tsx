"use client";

import RewardsPreferences from "./RewardsPreferences";

import Link from "next/link";
import { useState } from "react";

type DigitalCard = {
  customer: {
    firstName: string;
    enrolledAt: string;
  };

  program: {
    name: string;
    status: "ACTIVE" | "PAUSED" | "DRAFT";
    minimumQualifyingPurchase: number;
    nextRewardDiscountPercent: number;
    nextRewardMaximumDiscount: number;
    stampInactivityDays: number;
  };

  progress: {
    availableStamps: number;
    requiredStamps: number;
    remainingStamps: number;
    progressPercent: number;
    availableRewards: number;
    stampExpirationAt: string | null;
  };

  rewards: {
    id: number;
    type: string;
    discountPercent: number;
    maximumDiscount: number;
    minimumPurchase: number;
    expiresAt: string;
    status: string;
  }[];

  permissions: {
    canEarnStamps: boolean;
    canRedeemRewards: boolean;
    dailyRedemptionLimitReached: boolean;
    milestoneIssuancePending: boolean;
    requiresOwnerReview: boolean;
  };

  preferences: {
    whatsappConsent: boolean;
  };

  activity: {
    id: number;
    type: string;
    title: string;
    date: string;
  }[];

  calculatedAt: string;
};

export type { DigitalCard };

type Props = {
  card: DigitalCard;
  onRefresh: () => Promise<void>;
  onLogout: () => Promise<void>;
};

function money(amount: number) {
  return `$${amount.toLocaleString("es-CO")}`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Bogota",
  }).format(new Date(value));
}

function activityIcon(type: string) {
  if (type.startsWith("STAMP")) return "✧";
  if (type.startsWith("REWARD")) return "🎁";
  if (type === "MEMBER_ENROLLED") return "✓";

  return "↻";
}

export default function RewardsDigitalCard({
  card,
  onRefresh,
  onLogout,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const {
    customer,
    program,
    progress,
    rewards,
    permissions,
    preferences,
    activity,
  } = card;

  async function performAction(action: () => Promise<void>) {
    if (busy) return;

    setBusy(true);
    setError("");

    try {
      await action();
    } catch {
      setError("No se pudo completar la solicitud. Intenta nuevamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 pb-4">
      {/* Personalized membership card */}
      <section className="-mt-5 overflow-hidden rounded-3xl border border-[#BDAC7F] bg-[#254F3B] p-5 text-white shadow-lg sm:p-6">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs tracking-[0.25em] text-[#E8D3A0]">
              MI TARJETA DIGITAL
            </p>

            <h2 className="mt-3 text-2xl font-semibold">
              ¡Hola, {customer.firstName}!
            </h2>

            <p className="mt-2 text-xs text-white/70">
              Miembro desde {formatDate(customer.enrolledAt)}
            </p>
          </div>

          <span className="text-3xl text-[#E8D3A0]">✧</span>
        </div>

        <div className="mt-6 rounded-2xl border border-white/10 bg-[#315E49] p-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Mis sellos</p>

            <p className="text-xl font-bold text-[#E8D3A0]">
              {progress.availableStamps}/{progress.requiredStamps}
            </p>
          </div>

          <div className="mt-5 flex flex-wrap justify-center gap-3">
            {Array.from(
              {
                length: Math.min(progress.requiredStamps, 20),
              },
              (_, index) => {
                const filled = index < progress.availableStamps;

                return (
                  <div
                    key={index}
                    aria-label={
                      filled
                        ? `Sello ${index + 1} acumulado`
                        : `Sello ${index + 1} pendiente`
                    }
                    className={`flex h-11 w-11 items-center justify-center rounded-full border border-[#E8D3A0] text-xl font-semibold ${
                      filled
                        ? "bg-[#E8D3A0] text-[#254F3B]"
                        : "bg-[#254F3B] text-[#E8D3A0]"
                    }`}
                  >
                    {filled ? "✓" : "✧"}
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
            aria-valuenow={progress.progressPercent}
            className="mt-5 h-2 overflow-hidden rounded-full bg-[#254F3B]"
          >
            <div
              className="h-full rounded-full bg-[#E8D3A0]"
              style={{
                width: `${Math.min(
                  100,
                  Math.max(0, progress.progressPercent),
                )}%`,
              }}
            />
          </div>

          <p className="mt-4 text-center text-sm leading-relaxed">
            {permissions.milestoneIssuancePending
              ? "Tu próxima recompensa está pendiente de confirmación."
              : `¡Te faltan ${progress.remainingStamps} sellos para tu próximo ${program.nextRewardDiscountPercent}% de descuento!`}
          </p>
        </div>

        <p className="mt-4 text-center text-xs text-white/80">
          Acumula un sello con una compra elegible de{" "}
          {money(program.minimumQualifyingPurchase)} después de descuentos.
        </p>

        {progress.stampExpirationAt && progress.availableStamps > 0 && (
          <p className="mt-2 text-center text-xs text-[#E8D3A0]">
            Vigencia de sellos hasta {formatDate(progress.stampExpirationAt)}
          </p>
        )}
      </section>

      {/* Program status */}
      {program.status === "PAUSED" && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          El programa está temporalmente pausado. Puedes utilizar tus
          recompensas existentes si cumplen las condiciones.
        </div>
      )}

      {permissions.requiresOwnerReview && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Algunos beneficios requieren revisión. Nuestro equipo puede ayudarte
          en recepción.
        </div>
      )}

      {/* Available rewards */}
      <section>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold text-[#254F3B]">
            Mis recompensas
          </h2>

          <span className="rounded-full bg-[#E8EDE3] px-3 py-1 text-xs font-semibold text-[#254F3B]">
            {progress.availableRewards} disponibles
          </span>
        </div>

        {permissions.dailyRedemptionLimitReached && (
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            Ya utilizaste una recompensa hoy. Podrás utilizar otra a partir del
            próximo día.
          </p>
        )}

        <div className="mt-4 space-y-3">
          {rewards.length === 0 && (
            <div className="rounded-2xl border border-[#D6DDCF] bg-white p-6 text-center">
              <p className="text-3xl text-[#96753E]">✧</p>

              <p className="mt-3 font-semibold text-[#254F3B]">
                Tu próxima recompensa te espera
              </p>

              <p className="mt-2 text-sm text-neutral-600">
                Sigue acumulando sellos en tus visitas.
              </p>
            </div>
          )}

          {rewards.map((reward) => (
            <article
              key={reward.id}
              className="rounded-2xl border border-[#DDD0B3] bg-[#F3EBDD] p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold tracking-wide text-[#806330]">
                  {reward.type === "WELCOME"
                    ? "REGALO DE BIENVENIDA"
                    : "RECOMPENSA DE FIDELIDAD"}
                </p>

                <span className="text-2xl">🎁</span>
              </div>

              <p className="mt-3 text-4xl font-bold text-[#254F3B]">
                {reward.discountPercent}%
              </p>

              <p className="mt-1 font-medium text-[#254F3B]">de descuento</p>

              <p className="mt-3 text-sm text-neutral-700">
                Hasta {money(reward.maximumDiscount)} COP
              </p>

              <p className="mt-1 text-sm text-neutral-700">
                Compra mínima: {money(reward.minimumPurchase)}
              </p>

              <div className="mt-4 border-t border-[#DDD0B3] pt-3">
                <p className="text-xs text-[#675331]">
                  Vence el {formatDate(reward.expiresAt)}
                </p>

                <p className="mt-2 text-sm font-semibold text-[#254F3B]">
                  {reward.status === "REQUIRES_REVIEW"
                    ? "Requiere revisión"
                    : reward.status !== "AVAILABLE"
                      ? "No elegible actualmente"
                      : !permissions.canRedeemRewards
                        ? "Uso no disponible actualmente"
                        : "Disponible para una compra elegible"}
                </p>
              </div>
            </article>
          ))}
        </div>

        <p className="mt-3 text-xs leading-relaxed text-neutral-500">
          La elegibilidad de las recompensas se confirma al finalizar el cobro
          en TEFF.
        </p>
      </section>

      {/* Booking action */}
      <Link
        href="/book"
        className="block rounded-2xl bg-[#254F3B] px-5 py-4 text-center font-semibold text-white transition hover:bg-[#1B3D2D]"
      >
        Reservar mi próxima cita
      </Link>

      {/* Recent activity */}
      <section className="rounded-2xl border border-[#D6DDCF] bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">
          Actividad reciente
        </h2>

        {activity.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-500">
            Tus próximas visitas aparecerán aquí.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-neutral-100">
            {activity.map((event) => (
              <div key={event.id} className="flex items-center gap-3 py-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E8EDE3] text-lg text-[#254F3B]">
                  {activityIcon(event.type)}
                </div>

                <div>
                  <p className="text-sm font-medium text-neutral-800">
                    {event.title}
                  </p>

                  <p className="mt-1 text-xs text-neutral-500">
                    {formatDate(event.date)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Communication preferences */}
      <RewardsPreferences
        key={String(preferences.whatsappConsent)}
        whatsappConsent={preferences.whatsappConsent}
        onRefresh={onRefresh}
      />

      {/* Account controls */}
      <section className="space-y-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void performAction(onRefresh)}
          className="w-full rounded-xl border border-[#254F3B] bg-white px-4 py-3 text-sm font-semibold text-[#254F3B] disabled:opacity-50"
        >
          {busy ? "Procesando..." : "Actualizar mi tarjeta"}
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void performAction(onLogout)}
          className="w-full px-4 py-3 text-sm text-neutral-600 underline disabled:opacity-50"
        >
          Cerrar sesión
        </button>

        {error && (
          <p role="alert" className="text-center text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-center gap-4 text-xs text-neutral-500">
          <Link href="/rewards/terminos">Términos y condiciones</Link>

          <Link href="/privacidad">Privacidad</Link>
        </div>
      </section>
    </div>
  );
}
