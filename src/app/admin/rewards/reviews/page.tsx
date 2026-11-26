import Link from "next/link";
import Image from "next/image";

import { redirect } from "next/navigation";

import {
  ArrowLeft,
  ChevronRight,
  Search,
  ShieldAlert,
  Clock,
  CheckCircle,
  Archive,
  LockKeyhole,
} from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import { Prisma } from "@/generated/prisma/client";

import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";

import {
  loadOwnerReviewDirectory,
  resolveReviewFilter,
  type OwnerReviewFilter,
} from "@/lib/loyalty/owner-review-directory";

import {
  reviewTypeLabels,
  reviewStatusLabels,
  reviewStatusStyles,
} from "@/lib/loyalty/owner-review-labels";

import { getLoyaltyReviewClosurePolicy } from "@/lib/loyalty/review-closure-verification";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    status?: string | string[];
    q?: string | string[];
    page?: string | string[];
  }>;
};

const filters: {
  value: OwnerReviewFilter;
  label: string;
}[] = [
  {
    value: "pending",
    label: "Pendientes",
  },
  {
    value: "resolved",
    label: "Resueltos",
  },
  {
    value: "dismissed",
    label: "Descartados",
  },
  {
    value: "all",
    label: "Todos",
  },
];

function getUrl(filter: OwnerReviewFilter, query: string, page = 1) {
  const params = new URLSearchParams();

  if (filter !== "pending") {
    params.set("status", filter);
  }

  if (query) {
    params.set("q", query);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  const search = params.toString();

  return search ? `/admin/rewards/reviews?${search}` : "/admin/rewards/reviews";
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(value);
}

export default async function OwnerReviewsPage({ searchParams }: Props) {
  const session = await auth();

  // Authorization must happen before any
  // administrative review queries.

  if (!session?.user || session.user.role !== "OWNER") {
    redirect("/login");
  }

  const params = await searchParams;

  const filter = resolveReviewFilter(params.status);

  const query =
    typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";

  const parsedPage = typeof params.page === "string" ? Number(params.page) : 1;

  const page =
    Number.isSafeInteger(parsedPage) && parsedPage > 0 && parsedPage <= 10000
      ? parsedPage
      : 1;

  const directory = await prisma.$transaction(
    (tx) =>
      loadOwnerReviewDirectory(tx, {
        filter,
        query,
        page,
      }),

    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,

      maxWait: 5000,
      timeout: 10000,
    },
  );

  const metrics = [
    {
      label: "Pendientes",
      value: directory.counts.pending,
      color: "text-[#806330]",
      Icon: Clock,
    },
    {
      label: "Resueltos",
      value: directory.counts.resolved,
      color: "text-[#254F3B]",
      Icon: CheckCircle,
    },
    {
      label: "Descartados",
      value: directory.counts.dismissed,
      color: "text-neutral-600",
      Icon: Archive,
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
            <div>
              <p className="text-xs tracking-[0.14em] text-[#E8D3A0]">
                TEFF REWARDS · ADMINISTRACIÓN
              </p>

              <h1 className="mt-2 text-3xl font-semibold text-[#E8D3A0] sm:text-4xl">
                Casos de revisión
              </h1>

              <p className="mt-2 text-sm leading-relaxed text-white/80">
                Control y seguimiento de excepciones del programa.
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

        {/* Current global review counts */}

        <section className="grid grid-cols-3 gap-2 sm:gap-4">
          {metrics.map((item) => (
            <article
              key={item.label}
              className="min-w-0 rounded-xl border border-neutral-200 bg-white p-3 sm:p-5"
            >
              <item.Icon size={21} className={item.color} />

              <p className="mt-3 break-words text-xs text-neutral-600 sm:text-sm">
                {item.label}
              </p>

              <p
                className={`mt-2 text-2xl font-semibold sm:text-3xl ${item.color}`}
              >
                {item.value}
              </p>
            </article>
          ))}
        </section>

        {/* Administrative protection notice */}

        <section className="flex items-start gap-3 rounded-xl border border-[#E8D3A0] bg-[#FAF6EC] p-4 text-[#806330]">
          <LockKeyhole size={21} className="mt-0.5 shrink-0" />

          <div>
            <p className="text-sm font-semibold">Cierre protegido</p>

            <p className="mt-1 text-xs leading-relaxed sm:text-sm">
              Los casos pendientes requieren verificación antes de liberar
              restricciones o corregir beneficios. La revisión no modifica
              ventas, comisiones ni nómina.
            </p>
          </div>
        </section>

        {/* Search and filters */}

        <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
          <form
            action="/admin/rewards/reviews"
            method="get"
            className="flex flex-wrap gap-2"
          >
            <input type="hidden" name="status" value={filter} />

            <div className="relative min-w-0 flex-1">
              <Search
                size={19}
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400"
              />

              <input
                type="search"
                name="q"
                defaultValue={query}
                maxLength={100}
                placeholder="Buscar cliente, venta o caso"
                aria-label="Buscar cliente, venta o caso"
                className="min-h-12 w-full rounded-xl border border-neutral-300 bg-white py-3 pl-11 pr-3 text-sm text-neutral-900 outline-none focus:border-[#254F3B]"
              />
            </div>

            <button
              type="submit"
              className="min-h-12 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white"
            >
              Buscar
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {filters.map((item) => (
              <Link
                key={item.value}
                href={getUrl(item.value, query)}
                prefetch={false}
                className={`rounded-full px-4 py-2 text-xs font-medium sm:text-sm ${
                  item.value === filter
                    ? "bg-[#254F3B] text-white"
                    : "bg-[#F0F2E9] text-[#254F3B]"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </div>

          {query && (
            <div className="flex items-center justify-between gap-3 text-xs text-neutral-500">
              <span>Resultados para: {query}</span>

              <Link
                href={getUrl(filter, "")}
                prefetch={false}
                className="font-medium text-[#254F3B]"
              >
                Limpiar
              </Link>
            </div>
          )}

          {/* Empty state */}

          {directory.cases.length === 0 && (
            <div className="rounded-xl bg-neutral-50 px-4 py-12 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#E8EDE3]">
                {filter === "pending" && !query ? (
                  <CheckCircle size={28} className="text-[#254F3B]" />
                ) : (
                  <ShieldAlert size={28} className="text-[#254F3B]" />
                )}
              </div>

              <h2 className="mt-4 font-semibold text-neutral-900">
                {filter === "pending" && !query
                  ? "No hay casos pendientes"
                  : "No se encontraron casos"}
              </h2>

              <p className="mt-2 text-sm text-neutral-500">
                {filter === "pending" && !query
                  ? "Las excepciones que requieran revisión aparecerán aquí."
                  : "Intenta cambiar la búsqueda o el filtro seleccionado."}
              </p>
            </div>
          )}

          {/* Review cases */}

          <div className="space-y-3">
            {directory.cases.map((item) => {
              const policy = getLoyaltyReviewClosurePolicy(item.type);

              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-neutral-200 bg-white p-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-neutral-500">
                      Caso #{item.id}
                    </span>

                    <span
                      className={`rounded-full px-3 py-1 text-xs font-medium ${reviewStatusStyles[item.status]}`}
                    >
                      {reviewStatusLabels[item.status]}
                    </span>
                  </div>

                  <h2 className="mt-3 font-semibold text-neutral-900">
                    {reviewTypeLabels[item.type]}
                  </h2>

                  <p className="mt-1 text-sm text-neutral-600">
                    {item.member?.customer.name ?? "Cliente sin identificar"}
                  </p>

                  <p className="mt-2 text-xs text-neutral-500">
                    Venta #{item.saleId}
                    {" · "}
                    {formatDate(item.createdAt)}
                  </p>

                  <div className="mt-4 rounded-lg bg-neutral-50 p-3">
                    <p className="text-xs font-semibold text-neutral-600">
                      Motivo del caso
                    </p>

                    <p className="mt-2 break-words text-sm leading-relaxed text-neutral-700">
                      {item.reason}
                    </p>
                  </div>

                  {item.status === "PENDING" && (
                    <div className="mt-3 rounded-lg bg-[#F3EBDD] p-3 text-[#806330]">
                      <p className="text-xs font-semibold">
                        Verificación requerida
                      </p>

                      <p className="mt-2 text-xs leading-relaxed sm:text-sm">
                        {policy.message}
                      </p>
                    </div>
                  )}

                  {item.resolvedAt && (
                    <p className="mt-3 text-xs text-neutral-500">
                      Cerrado el {formatDate(item.resolvedAt)}
                      {item.resolvedBy?.name
                        ? ` · ${item.resolvedBy.name}`
                        : ""}
                    </p>
                  )}

                  <Link
                    href={`/admin/rewards/reviews/${item.id}`}
                    prefetch={false}
                    className="mt-4 flex min-h-11 items-center justify-between gap-3 rounded-lg border border-neutral-200 px-3 text-sm font-medium text-[#254F3B] hover:bg-[#F0F2E9]"
                  >
                    <span>
                      {item.status === "PENDING"
                        ? "Revisar caso"
                        : "Consultar caso"}
                    </span>

                    <ChevronRight size={19} />
                  </Link>
                </article>
              );
            })}
          </div>

          {/* Pagination */}

          {(page > 1 || directory.hasNextPage) && (
            <div className="flex items-center justify-between gap-3 border-t border-neutral-200 pt-4">
              {page > 1 ? (
                <Link
                  href={getUrl(filter, query, page - 1)}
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
                  href={getUrl(filter, query, page + 1)}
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
        </section>
      </div>
    </main>
  );
}
