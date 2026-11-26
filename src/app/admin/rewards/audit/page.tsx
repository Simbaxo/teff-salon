import Link from "next/link";
import Image from "next/image";

import { redirect } from "next/navigation";

import {
  ArrowLeft,
  Search,
  ClipboardList,
  CalendarDays,
  LockKeyhole,
} from "lucide-react";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";

import {
  auditCategoryLabels,
  resolveAuditCategory,
  type AuditCategory,
} from "@/lib/loyalty/owner-audit-labels";

import { loadOwnerAuditDirectory } from "@/lib/loyalty/owner-audit-directory";

import {
  resolveRewardsReportingPeriod,
  type RewardsReportingRange,
} from "@/lib/loyalty/owner-reporting-period";

import RewardsAuditEvent from "./RewardsAuditEvent";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    category?: string | string[];
    q?: string | string[];
    period?: string | string[];
    from?: string | string[];
    to?: string | string[];
    page?: string | string[];
  }>;
};

function getUrl(
  category: AuditCategory,
  query: string,
  range: RewardsReportingRange,
  page = 1,
) {
  const params = new URLSearchParams({
    category,
    period: range.period,
  });

  if (query) {
    params.set("q", query);
  }

  if (range.period === "custom") {
    params.set("from", range.startDate);
    params.set("to", range.endDate);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  return `/admin/rewards/audit?${params.toString()}`;
}

function calendarDate(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

const periods = [
  { value: "today", label: "Hoy" },
  { value: "week", label: "Esta semana" },
  { value: "month", label: "Este mes" },
] as const;

export default async function OwnerRewardsAuditPage({ searchParams }: Props) {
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

  // Check that the administrative account
  // is still active before retrieving audit data.

  const actor = await prisma.user.findUnique({
    where: {
      id: actorUserId,
    },

    select: {
      active: true,
      role: true,
    },
  });

  if (!actor || !actor.active || actor.role !== "OWNER") {
    redirect("/login");
  }

  const params = await searchParams;

  const category = resolveAuditCategory(params.category);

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

  const directory = await prisma.$transaction((tx) =>
    loadOwnerAuditDirectory(tx, {
      category,
      query,
      range,
      page,
    }),
  );

  const categories = Object.keys(auditCategoryLabels) as AuditCategory[];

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
                Auditoría
              </h1>

              <p className="mt-2 text-sm leading-relaxed text-white/80">
                Historial y trazabilidad de las operaciones del programa.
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

        {/* Audit protection notice */}

        <section className="flex items-start gap-3 rounded-xl border border-[#D6DDCF] bg-[#F0F2E9] p-4 text-[#254F3B]">
          <LockKeyhole size={21} className="mt-0.5 shrink-0" />

          <div>
            <p className="text-sm font-semibold">Historial protegido</p>

            <p className="mt-1 text-xs leading-relaxed sm:text-sm">
              Los eventos de auditoría se presentan en modo de solo lectura. No
              pueden editarse ni eliminarse desde esta interfaz.
            </p>
          </div>
        </section>

        {/* Search and filters */}

        <section className="space-y-5 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <form
            action="/admin/rewards/audit"
            method="get"
            className="flex flex-wrap gap-2"
          >
            <input type="hidden" name="category" value={category} />

            <input type="hidden" name="period" value={range.period} />

            {range.period === "custom" && (
              <>
                <input type="hidden" name="from" value={range.startDate} />

                <input type="hidden" name="to" value={range.endDate} />
              </>
            )}

            <div className="relative min-w-0 flex-1">
              <Search
                size={19}
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400"
              />

              <input
                type="search"
                name="q"
                defaultValue={query}
                maxLength={100}
                placeholder="Buscar evento, cliente o usuario"
                aria-label="Buscar evento, cliente o usuario"
                className="min-h-12 w-full rounded-xl border border-neutral-300 bg-white py-3 pl-11 pr-3 text-sm outline-none focus:border-[#254F3B]"
              />
            </div>

            <button
              type="submit"
              className="min-h-12 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white"
            >
              Buscar
            </button>
          </form>

          {/* Event categories */}

          <div className="flex flex-wrap gap-2">
            {categories.map((item) => (
              <Link
                key={item}
                href={getUrl(item, query, range)}
                prefetch={false}
                aria-current={category === item ? "page" : undefined}
                className={`rounded-full px-4 py-2 text-xs font-medium sm:text-sm ${
                  category === item
                    ? "bg-[#254F3B] text-white"
                    : "bg-[#F0F2E9] text-[#254F3B]"
                }`}
              >
                {auditCategoryLabels[item]}
              </Link>
            ))}
          </div>

          {/* Reporting period */}

          <div className="space-y-3 border-t border-neutral-200 pt-4">
            <div className="flex items-center gap-2">
              <CalendarDays size={19} className="text-[#254F3B]" />

              <p className="text-sm font-semibold text-[#254F3B]">
                Período del reporte
              </p>
            </div>

            <p className="text-xs text-neutral-500">
              {calendarDate(range.startDate)}
              {" — "}
              {calendarDate(range.endDate)}
            </p>

            <div className="flex flex-wrap gap-2">
              {periods.map((item) => (
                <Link
                  key={item.value}
                  href={getUrl(
                    category,
                    query,
                    resolveRewardsReportingPeriod({
                      period: item.value,
                    }),
                  )}
                  prefetch={false}
                  className={`rounded-full px-4 py-2 text-xs font-medium sm:text-sm ${
                    range.period === item.value
                      ? "bg-[#254F3B] text-white"
                      : "bg-[#F0F2E9] text-[#254F3B]"
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </div>

            <details
              open={range.period === "custom"}
              className="rounded-xl border border-neutral-200 p-3"
            >
              <summary className="cursor-pointer text-sm font-medium text-[#254F3B]">
                Rango personalizado
              </summary>

              <form
                action="/admin/rewards/audit"
                method="get"
                className="mt-4 grid gap-3 sm:grid-cols-2"
              >
                <input type="hidden" name="period" value="custom" />

                <input type="hidden" name="category" value={category} />

                <input type="hidden" name="q" value={query} />

                <label className="space-y-1 text-xs font-medium">
                  <span>Desde</span>

                  <input
                    type="date"
                    name="from"
                    defaultValue={range.startDate}
                    required
                    className="min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm"
                  />
                </label>

                <label className="space-y-1 text-xs font-medium">
                  <span>Hasta</span>

                  <input
                    type="date"
                    name="to"
                    defaultValue={range.endDate}
                    required
                    className="min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm"
                  />
                </label>

                <button
                  type="submit"
                  className="min-h-11 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white sm:col-span-2"
                >
                  Aplicar rango
                </button>
              </form>
            </details>
          </div>

          {query && (
            <div className="flex items-center justify-between gap-3 text-xs text-neutral-500">
              <span className="break-words">Resultados para: {query}</span>

              <Link
                href={getUrl(category, "", range)}
                prefetch={false}
                className="font-medium text-[#254F3B]"
              >
                Limpiar
              </Link>
            </div>
          )}
        </section>

        {/* Audit timeline */}

        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Historial de eventos</h2>

            <span className="text-xs text-neutral-500">
              Más recientes primero
            </span>
          </div>

          {directory.events.length === 0 ? (
            <div className="rounded-2xl border border-neutral-200 bg-white px-4 py-12 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#E8EDE3]">
                <ClipboardList size={28} className="text-[#254F3B]" />
              </div>

              <h3 className="mt-4 font-semibold">No se encontraron eventos</h3>

              <p className="mt-2 text-sm text-neutral-500">
                Intenta cambiar el período, la búsqueda o la categoría.
              </p>
            </div>
          ) : (
            directory.events.map((event) => (
              <RewardsAuditEvent key={event.id} event={event} />
            ))
          )}
        </section>

        {/* Pagination */}

        {(page > 1 || directory.hasNextPage) && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-4">
            {page > 1 ? (
              <Link
                href={getUrl(category, query, range, page - 1)}
                prefetch={false}
                className="rounded-lg border border-neutral-200 px-3 py-2 text-sm font-medium"
              >
                ← Anterior
              </Link>
            ) : (
              <span />
            )}

            <span className="text-xs text-neutral-500">Página {page}</span>

            {directory.hasNextPage ? (
              <Link
                href={getUrl(category, query, range, page + 1)}
                prefetch={false}
                className="rounded-lg border border-neutral-200 px-3 py-2 text-sm font-medium"
              >
                Siguiente →
              </Link>
            ) : (
              <span />
            )}
          </div>
        )}

        <footer className="pb-4 text-center text-xs text-neutral-500">
          Auditoría administrativa · Solo lectura
        </footer>
      </div>
    </main>
  );
}
