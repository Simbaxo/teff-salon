"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import CustomerRewardsActivity, {
  type RewardsActivityEvent,
} from "./CustomerRewardsActivity";

import {
  RefreshCw,
  Gift,
  CalendarDays,
  Copy,
  CheckCircle,
} from "lucide-react";

type Reward = {
  id: number;
  type: string;
  discountPercent: number;
  maximumDiscount: number;
  minimumPurchase: number;
  expiresAt: string;
  status: string;
};

type MembershipDetail =
  | {
      available: false;
      reason: string;
      message: string;
    }
  | {
      available: true;
      membershipStatus: string;
      programStatus: string;
      requiresOwnerReview: boolean;

      progress: {
        availableStamps: number;
        requiredStamps: number;
        remainingStamps: number;
        availableRewards: number;
        progressPercent: number;
      };

      rewards: Reward[];
      activity: RewardsActivityEvent[];
    };

const ENROLLMENT_URL = "https://teffbeauty.com/rewards";

function money(amount: number) {
  return `$${amount.toLocaleString("es-CO")} COP`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "America/Bogota",
  }).format(new Date(value));
}

function MembershipBadge({ status }: { status: string | null | undefined }) {
  const active = status === "ACTIVE";
  const suspended = status === "SUSPENDED";

  return (
    <span
      className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
        active
          ? "bg-green-100 text-green-800"
          : suspended
            ? "bg-amber-100 text-amber-800"
            : "bg-neutral-100 text-neutral-600"
      }`}
    >
      {active ? "Activa" : suspended ? "Suspendida" : "Sin membresía"}
    </span>
  );
}

type Props = {
  customerId: number;
};

export default function CustomerRewardsPanel({
  customerId,
}: Props) {
  const [detail, setDetail] =
    useState<MembershipDetail | null>(null);

  const [loadingDetail, setLoadingDetail] =
    useState(true);

  const [detailError, setDetailError] =
    useState("");

  const [copied, setCopied] =
    useState(false);

  const [refreshVersion, setRefreshVersion] =
    useState(0);

  useEffect(() => {
    const controller = new AbortController();

    setDetail(null);
    setDetailError("");
    setCopied(false);
    setLoadingDetail(true);

    async function loadMembership() {
      try {
        const response = await fetch(
          `/api/loyalty/staff?customerId=${customerId}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.error || "Error de consulta.",
          );
        }

        if (!controller.signal.aborted) {
          setDetail(data);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setDetailError(
            error instanceof Error
              ? error.message
              : "No se pudo cargar la membresía.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingDetail(false);
        }
      }
    }

    void loadMembership();

    return () => controller.abort();
  }, [customerId, refreshVersion]);

  async function copyEnrollmentLink() {
    try {
      await navigator.clipboard.writeText(
        ENROLLMENT_URL,
      );

      setCopied(true);
    } catch {
      setDetailError(
        "No se pudo copiar el enlace de inscripción.",
      );
    }
  }

  const membershipStatus =
    detail?.available === true
      ? detail.membershipStatus
      : null;

  return (
    <section className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 text-neutral-900 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Image
            src="/images/brand/teff-emblem.png"
            alt=""
            width={36}
            height={36}
            className="h-9 w-9 object-contain"
          />

          <div>
            <h2 className="text-xl font-semibold text-[#254F3B]">
              TEFF Rewards
            </h2>

            <p className="mt-1 text-xs text-neutral-600">
              Membresía y beneficios
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {detail?.available === true && (
            <MembershipBadge
              status={membershipStatus}
            />
          )}

          {detail?.available === false &&
            detail.reason === "MEMBER_NOT_FOUND" && (
              <MembershipBadge status={null} />
            )}

          <button
            type="button"
            disabled={loadingDetail}
            onClick={() =>
              setRefreshVersion(
                (previous) => previous + 1,
              )
            }
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-[#254F3B] disabled:opacity-50"
          >
            <RefreshCw
              size={16}
              className={
                loadingDetail ? "animate-spin" : ""
              }
            />

            Actualizar
          </button>
        </div>
      </div>

      {loadingDetail && (
              <p role="status" className="mt-5 text-sm text-neutral-600">
                Consultando membresía...
              </p>
            )}

            {detailError && (
              <p
                role="alert"
                className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700"
              >
                {detailError}
              </p>
            )}

            {/* Customer without membership */}

            {!loadingDetail && detail?.available === false && (
              <div className="mt-5 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
                <p className="font-medium">{detail.message}</p>

                {detail.reason === "MEMBER_NOT_FOUND" && !membershipStatus && (
                  <>
                    <p className="mt-3 text-sm leading-relaxed text-neutral-600">
                      Invita al cliente a formar parte de TEFF Rewards. El
                      cliente debe aceptar los términos y verificar su celular
                      desde su propio dispositivo.
                    </p>

                    <div className="mt-4 rounded-xl border border-[#D6DDCF] bg-white p-4 text-center">
                      <Image
    src="/images/brand/teff-rewards-qr.png"
    alt="Código QR de inscripción en TEFF Rewards"
    width={220}
    height={220}
    className="mx-auto h-48 w-48 rounded-lg bg-white"
  />

  <p className="mt-3 text-sm font-semibold text-[#254F3B]">
    Escanea para inscribirte
  </p>

  <p className="mt-1 text-xs text-neutral-600">
    Desde la cámara de tu celular.
  </p>

                      <p className="mt-3 font-medium text-[#254F3B]">
                        Inscripción en TEFF Rewards
                      </p>

                      <p className="mt-2 break-all text-xs text-neutral-600">
                        {ENROLLMENT_URL}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={copyEnrollmentLink}
                      className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#254F3B] px-4 py-3 text-sm font-medium text-white"
                    >
                      {copied ? <CheckCircle size={18} /> : <Copy size={18} />}

                      {copied
                        ? "Enlace copiado"
                        : "Copiar enlace de inscripción"}
                    </button>

                    <a
                      href={ENROLLMENT_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 block text-center text-sm font-medium text-[#254F3B] underline"
                    >
                      Abrir página de inscripción
                    </a>
                  </>
                )}
              </div>
            )}

            {/* Active customer benefits */}

            {!loadingDetail && detail?.available === true && (
              <div className="mt-5 space-y-5">
                <div className="rounded-2xl border border-[#BEAC82] bg-[#254F3B] p-4 text-white">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium">Sellos acumulados</p>

                    <p className="text-xl font-semibold text-[#E8D3A0]">
                      {detail.progress.availableStamps}/
                      {detail.progress.requiredStamps}
                    </p>
                  </div>

                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {Array.from(
                      {
                        length: Math.min(detail.progress.requiredStamps, 20),
                      },
                      (_, index) => {
                        const filled = index < detail.progress.availableStamps;

                        return (
                          <div
                            key={index}
                            role="img"
                            aria-label={`Sello ${index + 1}: ${
                              filled ? "acumulado" : "pendiente"
                            }`}
                            className={`flex h-10 w-10 items-center justify-center rounded-full border ${
                              filled
                                ? "border-[#E8D3A0] bg-[#E8D3A0]"
                                : "border-[#829986] bg-transparent"
                            }`}
                          >
                            <Image
                              src={
                                filled
                                  ? "/images/brand/teff-emblem.png"
                                  : "/images/brand/teff-emblem-gold.png"
                              }
                              alt=""
                              width={27}
                              height={27}
                              className={
                                filled
                                  ? "object-contain"
                                  : "object-contain opacity-40"
                              }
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
                    aria-valuenow={detail.progress.progressPercent}
                    className="mt-5 h-1.5 overflow-hidden rounded-full bg-[#193C2D]"
                  >
                    <div
                      className="h-full rounded-full bg-[#E8D3A0]"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(0, detail.progress.progressPercent),
                        )}%`,
                      }}
                    />
                  </div>

                  <p className="mt-4 text-center text-xs text-white/85">
                    Sellos restantes: {detail.progress.remainingStamps}
                  </p>
                </div>

                {detail.programStatus === "PAUSED" && (
                  <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                    El programa está temporalmente pausado.
                  </p>
                )}

                {detail.requiresOwnerReview && (
                  <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                    Algunos beneficios requieren revisión administrativa.
                  </p>
                )}

                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-[#254F3B]">Recompensas</h3>

                  <span className="text-xs text-neutral-600">
                    {detail.progress.availableRewards}{" "}
                    {detail.progress.availableRewards === 1
                      ? "disponible"
                      : "disponibles"}
                  </span>
                </div>

                {detail.rewards.length === 0 && (
                  <p className="rounded-xl bg-neutral-50 p-4 text-center text-sm text-neutral-600">
                    No hay recompensas disponibles.
                  </p>
                )}

                {detail.rewards.map((reward) => (
                  <article
                    key={reward.id}
                    className="rounded-xl border border-[#DDD0B3] bg-[#F3EBDD] p-4"
                  >
                    <div className="flex items-center justify-between gap-2 text-[#806330]">
                      <p className="text-xs font-medium">
                        {reward.type === "WELCOME"
                          ? "BIENVENIDA"
                          : reward.type === "BIRTHDAY"
                            ? "CUMPLEAÑOS"
                            : reward.type === "REFERRAL"
                              ? "INVITACIÓN"
                              : "FIDELIDAD"}
                      </p>

                      <Gift size={23} />
                    </div>

                    <p className="mt-3 text-2xl font-semibold text-[#254F3B]">
                      {reward.discountPercent}% de descuento
                    </p>

                    <p className="mt-2 text-sm text-neutral-700">
                      Hasta {money(reward.maximumDiscount)}
                    </p>

                    <p className="mt-1 text-sm text-neutral-700">
                      Compra mínima: {money(reward.minimumPurchase)}
                    </p>

                    <div className="mt-3 space-y-3 border-t border-[#DDD0B3] pt-3">
                      <div className="flex items-center gap-2 text-[#675331]">
                        <CalendarDays size={16} />

                        <p className="text-xs">
                          Vence: {formatDate(reward.expiresAt)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 text-[#254F3B]">
                        {reward.status === "AVAILABLE" && (
                          <CheckCircle size={17} />
                        )}

                        <p className="text-sm font-medium">
                          {reward.status === "AVAILABLE"
                            ? "Disponible"
                            : reward.status === "REQUIRES_REVIEW"
                              ? "Requiere revisión"
                              : "No elegible"}
                        </p>
                      </div>
                    </div>
                  </article>
                ))}

                <CustomerRewardsActivity
                  activity={detail.activity ?? []}
                />

                <p className="text-xs leading-relaxed text-neutral-600">
                  La elegibilidad final de cada recompensa se confirma durante
                  el cobro.
                </p>
              </div>
            )}
    </section>
  );
}
