import Link from "next/link";
import Image from "next/image";

import { redirect } from "next/navigation";

import {
  ArrowLeft,
  Bell,
  RefreshCw,
  Smartphone,
  MessageCircle,
  LockKeyhole,
} from "lucide-react";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import { Prisma } from "@/generated/prisma/client";

import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";

import {
  notificationTypeLabels,
  notificationChannelLabels,
  notificationStatusLabels,
  notificationStatusStyles,
  resolveNotificationType,
  resolveNotificationChannel,
  resolveNotificationStatus,
} from "@/lib/loyalty/owner-notification-labels";

import { resolveRewardsReportingPeriod } from "@/lib/loyalty/owner-reporting-period";

import { loadOwnerNotificationDirectory } from "@/lib/loyalty/owner-notification-directory";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    type?: string | string[];
    channel?: string | string[];
    status?: string | string[];
    q?: string | string[];
    period?: string | string[];
    from?: string | string[];
    to?: string | string[];
    page?: string | string[];
  }>;
};

const BASE_URL = "/admin/rewards/notifications";

const inputClass =
  "min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm";

function formatDate(value: Date | null) {
  if (!value) return "—";

  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(value);
}

function number(value: number) {
  return value.toLocaleString("es-CO");
}

export default async function OwnerNotificationsPage({ searchParams }: Props) {
  const session = await auth();

  if (!session?.user || session.user.role !== "OWNER") {
    redirect("/login");
  }

  const actorUserId = Number(session.user.id);

  if (
    !Number.isSafeInteger(actorUserId) ||
    actorUserId <= 0 ||
    actorUserId > 2_147_483_647
  ) {
    redirect("/login");
  }

  const params = await searchParams;

  const type = resolveNotificationType(params.type);

  const channel = resolveNotificationChannel(params.channel);

  const status = resolveNotificationStatus(params.status);

  const query =
    typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";

  const range = resolveRewardsReportingPeriod(params);

  const requestedPage =
    typeof params.page === "string" ? Number(params.page) : 1;

  const page =
    Number.isSafeInteger(requestedPage) &&
    requestedPage > 0 &&
    requestedPage <= 10000
      ? requestedPage
      : 1;

  const directory = await prisma
    .$transaction(
      (tx) =>
        loadOwnerNotificationDirectory(tx, {
          actorUserId,
          type,
          channel,
          status,
          query,
          range,
          page,
        }),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 5000,
        timeout: 10000,
      },
    )
    .catch((error: unknown) => {
      if (
        error instanceof Error &&
        error.message === "LOYALTY_NOTIFICATION_ACCESS_DENIED"
      ) {
        redirect("/login");
      }

      throw error;
    });

  const { statistics, notifications } = directory;

  function getUrl(nextPage = 1) {
    const search = new URLSearchParams({
      type,
      channel,
      status,
      period: range.period,
    });

    if (query) {
      search.set("q", query);
    }

    if (range.period === "custom") {
      search.set("from", range.startDate);
      search.set("to", range.endDate);
    }

    if (nextPage > 1) {
      search.set("page", String(nextPage));
    }

    return `${BASE_URL}?${search.toString()}`;
  }

  const metrics = [
    {
      label: "Total",
      value: statistics.total,
      color: "text-[#254F3B]",
    },
    {
      label: "Entregadas",
      value: statistics.delivered,
      color: "text-[#254F3B]",
    },
    {
      label: "Pendientes",
      value: statistics.pending,
      color: "text-amber-700",
    },
    {
      label: "Fallidas",
      value: statistics.failed,
      color: "text-red-700",
    },
    {
      label: "En proceso",
      value: statistics.processing,
      color: "text-blue-700",
    },
    {
      label: "Aceptadas",
      value: statistics.accepted,
      color: "text-indigo-700",
    },
    {
      label: "Enviadas",
      value: statistics.sent,
      color: "text-blue-700",
    },
    {
      label: "Leídas",
      value: statistics.read,
      color: "text-[#254F3B]",
    },
    {
      label: "Canceladas",
      value: statistics.cancelled,
      color: "text-neutral-600",
    },
  ];

  return (
    <main className="min-h-screen bg-neutral-100 px-4 py-6 text-neutral-900 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <InternalHeader
          userRole={session.user.role}
          userName={session.user.name}
        />

        <AdminNav userRole={session.user.role} />

        <Link
          href="/admin/rewards"
          prefetch={false}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#254F3B]"
        >
          <ArrowLeft size={18} />
          Volver a TEFF Rewards
        </Link>

        {/* Branded header */}

        <header className="rounded-2xl bg-[#254F3B] p-5 text-white sm:p-7">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs tracking-[0.14em] text-[#E8D3A0]">
                TEFF REWARDS · ADMINISTRACIÓN
              </p>

              <h1 className="mt-2 text-3xl font-semibold text-[#E8D3A0] sm:text-4xl">
                Centro de notificaciones
              </h1>

              <p className="mt-2 text-sm text-white/80">
                Seguimiento de las comunicaciones del programa.
              </p>
            </div>

            <Image
              src="/images/brand/teff-emblem-gold.png"
              alt=""
              width={76}
              height={76}
              className="h-14 w-14 shrink-0 object-contain sm:h-20 sm:w-20"
            />
          </div>
        </header>

        {/* Read-only notice */}

        <section className="flex items-start gap-3 rounded-xl border border-[#D6DDCF] bg-[#F0F2E9] p-4 text-[#254F3B]">
          <LockKeyhole size={20} className="mt-0.5 shrink-0" />

          <div>
            <p className="text-sm font-semibold">Centro de seguimiento</p>

            <p className="mt-1 text-xs leading-relaxed sm:text-sm">
              Consulta el historial y estado de las notificaciones. Esta
              interfaz no envía ni reenvía mensajes.
            </p>
          </div>
        </section>

        {/* Reporting period */}

        <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-[#254F3B]">
                Período del reporte
              </h2>

              <p className="mt-1 text-xs text-neutral-500">
                {range.startDate} — {range.endDate}
              </p>
            </div>

            <Link
              href={getUrl(page)}
              prefetch={false}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-[#254F3B]"
            >
              <RefreshCw size={15} />
              Actualizar
            </Link>
          </div>

          <form
            action={BASE_URL}
            method="get"
            className="grid gap-3 sm:grid-cols-3"
          >
            <input type="hidden" name="type" value={type} />

            <input type="hidden" name="channel" value={channel} />

            <input type="hidden" name="status" value={status} />

            <input type="hidden" name="q" value={query} />

            <label className="space-y-1 text-xs font-medium">
              <span>Período</span>

              <select
                name="period"
                defaultValue={range.period}
                className={inputClass}
              >
                <option value="today">Hoy</option>
                <option value="week">Esta semana</option>
                <option value="month">Este mes</option>
                <option value="custom">Rango personalizado</option>
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>Desde</span>

              <input
                type="date"
                name="from"
                defaultValue={range.startDate}
                className={inputClass}
              />
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>Hasta</span>

              <input
                type="date"
                name="to"
                defaultValue={range.endDate}
                className={inputClass}
              />
            </label>

            <button
              type="submit"
              className="min-h-11 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white sm:col-span-3"
            >
              Aplicar período
            </button>
          </form>

          <p className="text-xs text-neutral-500">
            Las fechas personalizadas se aplican al seleccionar Rango
            personalizado.
          </p>
        </section>

        {/* Summary statistics */}

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Resumen de comunicaciones</h2>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {metrics.map((metric) => (
              <article
                key={metric.label}
                className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5"
              >
                <p className="text-sm text-neutral-600">{metric.label}</p>

                <p className={`mt-2 text-3xl font-semibold ${metric.color}`}>
                  {number(metric.value)}
                </p>
              </article>
            ))}
          </div>

          <p className="text-xs leading-relaxed text-neutral-500">
            Estadísticas de notificaciones creadas durante el período
            seleccionado. Las entregadas incluyen las leídas. Las notificaciones
            enviadas todavía pueden estar pendientes de confirmación.
          </p>
        </section>

        {/* Communication channels */}

        <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
          <h2 className="text-lg font-semibold text-[#254F3B]">
            Canales de comunicación
          </h2>

          {[
            {
              key: "DIGITAL_CARD" as const,
              label: "Tarjeta digital",
              Icon: Smartphone,
            },
            {
              key: "WHATSAPP" as const,
              label: "WhatsApp",
              Icon: MessageCircle,
            },
          ].map(({ key, label, Icon }) => {
            const count = statistics.byChannel[key];

            const breakdown = statistics.byChannelAndStatus[key];

            const percent =
              statistics.total > 0 ? (count / statistics.total) * 100 : 0;

            return (
              <div key={key} className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-sm font-medium text-[#254F3B]">
                    <Icon size={20} />
                    {label}
                  </span>

                  <span className="text-sm font-semibold">{number(count)}</span>
                </div>

                <div
                  role="progressbar"
                  aria-label={label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(percent)}
                  className="h-2 overflow-hidden rounded-full bg-[#E8EDE3]"
                >
                  <div
                    className="h-full rounded-full bg-[#254F3B]"
                    style={{
                      width: `${percent}%`,
                    }}
                  />
                </div>

                <p className="text-xs text-neutral-500">
                  {breakdown.DELIVERED + breakdown.READ} entregadas ·{" "}
                  {breakdown.ACCEPTED} aceptadas · {breakdown.PENDING}{" "}
                  pendientes · {breakdown.FAILED} fallidas
                </p>
              </div>
            );
          })}
        </section>

        {/* Directory filters */}

        <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <h2 className="text-lg font-semibold text-[#254F3B]">
            Historial de notificaciones
          </h2>

          <form
            action={BASE_URL}
            method="get"
            className="grid gap-3 sm:grid-cols-3"
          >
            <input type="hidden" name="period" value={range.period} />

            {range.period === "custom" && (
              <>
                <input type="hidden" name="from" value={range.startDate} />

                <input type="hidden" name="to" value={range.endDate} />
              </>
            )}

            <label className="space-y-1 text-xs font-medium sm:col-span-3">
              <span>Buscar</span>

              <input
                type="search"
                name="q"
                defaultValue={query}
                maxLength={100}
                placeholder="Nombre, teléfono o ID"
                className={inputClass}
              />
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>Canal</span>

              <select
                name="channel"
                defaultValue={channel}
                className={inputClass}
              >
                <option value="ALL">Todos los canales</option>

                {Object.entries(notificationChannelLabels).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>Estado</span>

              <select
                name="status"
                defaultValue={status}
                className={inputClass}
              >
                <option value="ALL">Todos los estados</option>

                {Object.entries(notificationStatusLabels).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium">
              <span>Tipo</span>

              <select name="type" defaultValue={type} className={inputClass}>
                <option value="ALL">Todos los tipos</option>

                {Object.entries(notificationTypeLabels).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </label>

            <button
              type="submit"
              className="min-h-11 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white sm:col-span-2"
            >
              Aplicar filtros
            </button>

            <Link
              href={BASE_URL}
              prefetch={false}
              className="flex min-h-11 items-center justify-center rounded-xl border border-neutral-300 px-4 text-sm font-medium text-[#254F3B]"
            >
              Limpiar filtros
            </Link>
          </form>
        </section>

        {/* Notification directory */}

        <section className="space-y-3">
          {notifications.length === 0 ? (
            <div className="rounded-2xl border border-neutral-200 bg-white p-10 text-center">
              <Bell size={32} className="mx-auto text-[#254F3B]" />

              <h3 className="mt-4 font-semibold">
                No se encontraron notificaciones
              </h3>

              <p className="mt-2 text-sm text-neutral-500">
                Intenta cambiar los filtros o el período del reporte.
              </p>
            </div>
          ) : (
            notifications.map((item) => (
              <article
                key={item.id}
                className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-neutral-500">
                      Notificación #{item.id}
                    </p>

                    <h3 className="mt-1 break-words font-semibold text-[#254F3B]">
                      {item.member.customer.name}
                    </h3>

                    <p className="mt-1 text-sm">
                      {notificationTypeLabels[item.type]}
                    </p>
                  </div>

                  <span
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${notificationStatusStyles[item.status]}`}
                  >
                    {notificationStatusLabels[item.status]}
                  </span>
                </div>

                <p className="break-words text-sm text-neutral-700">
                  {item.title}
                </p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-neutral-500">
                  <span className="inline-flex items-center gap-1.5">
                    {item.channel === "WHATSAPP" ? (
                      <MessageCircle size={15} />
                    ) : (
                      <Smartphone size={15} />
                    )}

                    {notificationChannelLabels[item.channel]}
                  </span>

                  <span>{formatDate(item.createdAt)}</span>
                </div>

                {item.failureDescription && (
                  <div
                    className={`rounded-xl border p-3 text-xs leading-relaxed ${
                      item.status === "FAILED"
                        ? "border-red-200 bg-red-50 text-red-800"
                        : "border-amber-200 bg-amber-50 text-amber-800"
                    }`}
                  >
                    <p className="font-semibold">
                      {item.status === "PENDING"
                        ? "Reintento pendiente"
                        : "Incidencia de procesamiento"}
                    </p>

                    <p className="mt-1">{item.failureDescription}</p>
                  </div>
                )}

                {item.cancellationDescription && (
                  <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs leading-relaxed text-neutral-600">
                    <p className="font-semibold">Motivo de cancelación</p>

                    <p className="mt-1">{item.cancellationDescription}</p>
                  </div>
                )}

                <details className="rounded-xl border border-neutral-200 p-3">
                  <summary className="cursor-pointer text-xs font-medium text-[#254F3B]">
                    Detalles de procesamiento
                  </summary>

                  <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                    {[
                      {
                        label: "Membresía",
                        value: `#${item.memberId}`,
                      },
                      {
                        label: "Programada para",
                        value: formatDate(item.scheduledFor),
                      },
                      {
                        label: "Intentos",
                        value: `${item.attempts}/${item.maxAttempts}`,
                      },
                      {
                        label: "Próximo intento",
                        value: formatDate(item.nextAttemptAt),
                      },
                      {
                        label: "Aceptada por el proveedor",
                        value: formatDate(item.acceptedAt),
                      },
                      {
                        label: "Enviada",
                        value: formatDate(item.sentAt),
                      },
                      {
                        label: "Entregada",
                        value: formatDate(item.deliveredAt),
                      },
                      {
                        label: "Leída",
                        value: formatDate(item.readAt),
                      },
                      {
                        label: "Cancelada",
                        value: formatDate(item.cancelledAt),
                      },
                    ].map((detail) => (
                      <div key={detail.label}>
                        <dt className="text-neutral-500">{detail.label}</dt>

                        <dd className="mt-1 font-medium">{detail.value}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              </article>
            ))
          )}
        </section>

        {/* Pagination */}

        {(page > 1 || directory.hasNextPage) && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-4">
            {page > 1 ? (
              <Link
                href={getUrl(page - 1)}
                prefetch={false}
                className="rounded-lg border px-3 py-2 text-sm"
              >
                ← Anterior
              </Link>
            ) : (
              <span />
            )}

            <span className="text-xs text-neutral-500">Página {page}</span>

            {directory.hasNextPage && page < 10000 ? (
              <Link
                href={getUrl(page + 1)}
                prefetch={false}
                className="rounded-lg border px-3 py-2 text-sm"
              >
                Siguiente →
              </Link>
            ) : (
              <span />
            )}
          </div>
        )}

        <footer className="pb-4 text-center text-xs text-neutral-500">
          Última consulta: {formatDate(directory.calculatedAt)}
          {" · "}
          Solo lectura
        </footer>
      </div>
    </main>
  );
}
