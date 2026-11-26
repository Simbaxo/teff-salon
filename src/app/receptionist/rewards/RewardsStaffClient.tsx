"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";

import {
  Search,
  X,
  ChevronRight,
  UserRound,
  MessageCircle,
  RefreshCw,
  Gift,
  CalendarDays,
  Copy,
  CheckCircle,
} from "lucide-react";

type Customer = {
  id: number;
  name: string;
  phone: string | null;

  loyaltyMember: {
    status: "ACTIVE" | "SUSPENDED";
    enrolledAt: string;
  } | null;
};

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

function getWhatsAppUrl(phone: string | null) {
  if (!phone) return null;

  const normalized = phone.trim();

  // Use only plausible international numbers.
  // Never guess an international country code.

  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    return null;
  }

  return `https://wa.me/${normalized.slice(1)}`;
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

export default function RewardsStaffClient() {
  const [query, setQuery] = useState("");

  const [customers, setCustomers] = useState<Customer[]>([]);

  const [selected, setSelected] = useState<Customer | null>(null);

  const [detail, setDetail] = useState<MembershipDetail | null>(null);

  const [searching, setSearching] = useState(false);

  const [loadingDetail, setLoadingDetail] = useState(false);

  const [searchError, setSearchError] = useState("");

  const [detailError, setDetailError] = useState("");

  const [copied, setCopied] = useState(false);

  const [refreshVersion, setRefreshVersion] = useState(0);

  const selectedId = selected?.id ?? null;

  // Customer search.

  useEffect(() => {
    const controller = new AbortController();

    const normalized = query.trim();

    setCustomers([]);
    setSearchError("");

    if (normalized.length < 2) {
      setSearching(false);
      return () => controller.abort();
    }

    setSearching(true);

    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/loyalty/staff?q=${encodeURIComponent(normalized)}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Error de búsqueda.");
        }

        if (!controller.signal.aborted) {
          setCustomers(data.customers ?? []);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setSearchError(
            error instanceof Error
              ? error.message
              : "No se pudieron buscar los clientes.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, refreshVersion]);

  // Selected customer membership.

  useEffect(() => {
    setDetail(null);
    setDetailError("");
    setCopied(false);

    if (selectedId === null) {
      setLoadingDetail(false);
      return;
    }

    const controller = new AbortController();

    setLoadingDetail(true);

    async function loadMembership() {
      try {
        const response = await fetch(
          `/api/loyalty/staff?customerId=${selectedId}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Error de consulta.");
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
  }, [selectedId, refreshVersion]);

  async function copyEnrollmentLink() {
    try {
      await navigator.clipboard.writeText(ENROLLMENT_URL);

      setCopied(true);
    } catch {
      setDetailError(
        "No se pudo copiar el enlace. Puedes abrir la página de inscripción.",
      );
    }
  }

  function clearSearch() {
    setQuery("");
    setSelected(null);
    setDetail(null);
    setDetailError("");
    setCopied(false);
  }

  const whatsappUrl = getWhatsAppUrl(selected?.phone ?? null);

  const refreshedCustomer = customers.find(
    (customer) => customer.id === selectedId,
  );

  const membershipStatus =
    detail?.available === true
      ? detail.membershipStatus
      : detail?.available === false && detail.reason === "MEMBER_NOT_FOUND"
        ? null
        : (refreshedCustomer ?? selected)?.loyaltyMember?.status;

  return (
    <div className="grid items-start gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      {/* Customer search */}

      <section className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Buscar cliente</h2>

        <p className="mt-1 text-xs text-neutral-600 sm:text-sm">
          Consulta por nombre o número de celular.
        </p>

        <div className="relative mt-4">
          <Search
            size={19}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
          />

          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(null);
              setDetail(null);
            }}
            placeholder="Nombre o celular"
            aria-label="Buscar cliente"
            className="min-h-12 w-full rounded-xl border border-neutral-300 py-3 pl-10 pr-12 text-base text-neutral-900 outline-none focus:border-[#254F3B] [&::-webkit-search-cancel-button]:hidden"
          />

          {query && (
            <button
              type="button"
              aria-label="Limpiar búsqueda"
              onClick={clearSearch}
              className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {searching && (
          <p role="status" className="mt-4 text-sm text-neutral-500">
            Buscando clientes...
          </p>
        )}

        {searchError && (
          <p role="alert" className="mt-4 text-sm text-red-700">
            {searchError}
          </p>
        )}

        {!searching &&
          !searchError &&
          query.trim().length >= 3 &&
          customers.length === 0 && (
            <p className="mt-4 text-sm text-neutral-500">
              No se encontraron clientes.
            </p>
          )}

        <div className="mt-4 space-y-2">
          {customers.map((customer) => (
            <button
              key={customer.id}
              type="button"
              onClick={() => {
                setSelected(customer);
                setDetail(null);

                if (selectedId === customer.id) {
                  setRefreshVersion((previous) => previous + 1);
                }
              }}
              aria-pressed={selectedId === customer.id}
              className={`w-full rounded-xl border p-3 text-left transition ${
                selectedId === customer.id
                  ? "border-[#254F3B] bg-[#F0F4EE]"
                  : "border-neutral-200 hover:bg-neutral-50"
              }`}
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold">
                    {customer.name}
                  </p>

                  {customer.phone && (
                    <p className="mt-1 break-all text-xs text-neutral-600">
                      {customer.phone}
                    </p>
                  )}

                  <div className="mt-2">
                    <MembershipBadge status={customer.loyaltyMember?.status} />
                  </div>
                </div>

                <ChevronRight
                  size={18}
                  className="mt-1 shrink-0 text-[#254F3B]"
                />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Customer details */}

      <section className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
        {!selected ? (
          <div className="py-10 text-center">
            <Image
              src="/images/brand/teff-emblem.png"
              alt=""
              width={48}
              height={48}
              className="mx-auto opacity-70"
            />

            <h2 className="mt-4 font-semibold text-[#254F3B]">
              Selecciona un cliente
            </h2>

            <p className="mt-2 text-sm text-neutral-600">
              Consulta su membresía y beneficios.
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <h2 className="min-w-0 break-words text-xl font-semibold">
                {selected.name}
              </h2>

              <MembershipBadge status={membershipStatus} />
            </div>

            {/* Phone and WhatsApp shortcut */}

            {selected.phone && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="break-all text-sm text-neutral-600">
                  {selected.phone}
                </p>

                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Abrir WhatsApp de ${selected.name}`}
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-xs font-semibold text-green-800 hover:bg-green-100"
                  >
                    <MessageCircle size={17} />
                    WhatsApp
                  </a>
                )}
              </div>
            )}

            {/* Customer actions */}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3">
              <Link
                href={`/staff/customers/${selected.id}`}
                className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[#254F3B] hover:underline"
              >
                <UserRound size={17} />
                Ver perfil del cliente
              </Link>

              <button
                type="button"
                disabled={loadingDetail || searching}
                onClick={() => setRefreshVersion((previous) => previous + 1)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-[#254F3B] disabled:opacity-50"
              >
                <RefreshCw
                  size={16}
                  className={loadingDetail ? "animate-spin" : ""}
                />
                Actualizar
              </button>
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
                    No hay recompensas registradas.
                  </p>
                )}

                {detail.rewards.map((reward) => (
                  <article
                    key={reward.id}
                    className="rounded-xl border border-[#DDD0B3] bg-[#F3EBDD] p-4"
                  >
                    <div className="flex items-center justify-between gap-2 text-[#806330]">
                      <p className="text-xs font-medium">
                        {reward.type === "WELCOME" ? "BIENVENIDA" : "FIDELIDAD"}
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

                <p className="text-xs leading-relaxed text-neutral-600">
                  La elegibilidad final de cada recompensa se confirma durante
                  el cobro.
                </p>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
