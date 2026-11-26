"use client";

import { useState } from "react";
import Link from "next/link";

import {
  CheckCircle,
  Clock,
  ShieldAlert,
  CalendarX,
  CalendarDays,
  ClipboardList,
  Search,
  LockKeyhole,
  ChevronRight,
  Flower,
  Users,
} from "lucide-react";

import type { OwnerHistoricalImportSummary } from "@/lib/loyalty/owner-historical-import-summary";

import { addTeffDays } from "@/lib/datetime";

type Props = {
  data: OwnerHistoricalImportSummary;
  replacementAvailable: boolean;
};

type Filter =
  | "ALL"
  | "PENDING"
  | "APPLIED"
  | "REQUIRES_REVIEW"
  | "EXPIRED"
  | "SUPERSEDED";

const filters: {
  value: Filter;
  label: string;
}[] = [
  { value: "ALL", label: "Todos" },
  { value: "PENDING", label: "Pendientes" },
  { value: "APPLIED", label: "Aplicados" },
  { value: "REQUIRES_REVIEW", label: "En revisión" },
  { value: "EXPIRED", label: "Vencidos" },
  { value: "SUPERSEDED", label: "Reemplazados" },
];

const statusLabels: Record<string, string> = {
  PENDING: "Pendiente",
  APPLIED: "Aplicado",
  REQUIRES_REVIEW: "Requiere revisión",
  EXPIRED: "Vencido",
  SUPERSEDED: "Reemplazado",
};

function money(value: number) {
  return `$${value.toLocaleString("es-CO")} COP`;
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Bogota",
  })
    .format(new Date(value))
    .replace(/[\u00A0\u202F]/g, " ");
}

function calendarDate(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeZone: "UTC",
  })
    .format(new Date(`${value}T00:00:00.000Z`))
    .replace(/[\u00A0\u202F]/g, " ");
}

function InfoRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 text-sm">
      <span className="text-neutral-500">{label}</span>

      <span className="max-w-[60%] break-words text-right font-medium text-[#254F3B]">
        {value}
      </span>
    </div>
  );
}

export default function ApprovedHistoricalImport({
  data,
  replacementAvailable,
}: Props) {
  const { batch, summary, credits } = data;

  const [filter, setFilter] = useState<Filter>("ALL");

  const [query, setQuery] = useState("");

  const [page, setPage] = useState(1);

  const pageSize = 25;

  const normalizedQuery = query.trim().toLowerCase();

  const filteredCredits = credits.filter((credit) => {
    if (filter !== "ALL" && credit.status !== filter) {
      return false;
    }

    if (!normalizedQuery) return true;

    return (
      credit.customer.name.toLowerCase().includes(normalizedQuery) ||
      String(credit.saleId) === normalizedQuery.replace(/^#/, "") ||
      String(credit.customerId) === normalizedQuery.replace(/^#/, "")
    );
  });

  const totalPages = Math.max(1, Math.ceil(filteredCredits.length / pageSize));

  const currentPage = Math.min(page, totalPages);

  const visibleCredits = filteredCredits.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  const metrics = [
    {
      label: "Créditos pendientes",
      value: summary.pending,
      Icon: Clock,
      color: "text-[#96753E]",
    },
    {
      label: "Créditos aplicados",
      value: summary.applied,
      Icon: CheckCircle,
      color: "text-[#254F3B]",
    },
    {
      label: "Requieren revisión",
      value: summary.requiresReview,
      Icon: ShieldAlert,
      color: "text-[#806330]",
    },
    {
      label: "Créditos vencidos",
      value: summary.expired,
      Icon: CalendarX,
      color: "text-neutral-500",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Approved batch */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#E8EDE3] text-[#254F3B]">
            <CheckCircle size={26} />
          </div>

          <div>
            <h2 className="text-lg font-semibold text-[#254F3B]">
              Importación aprobada
            </h2>

            <p className="mt-1 text-xs text-neutral-500">
              Importación #{batch.id}
            </p>
          </div>
        </div>

        <div className="mt-5 divide-y divide-neutral-100">
          <InfoRow
            label="Lanzamiento previsto"
            value={formatDate(batch.plannedLaunchAt)}
          />

          <InfoRow
            label="Período histórico"
            value={
              `${calendarDate(batch.windowStart)} — ` +
              calendarDate(addTeffDays(batch.windowEnd, -1))
            }
          />

          <InfoRow
            label="Fecha límite de inscripción"
            value={formatDate(batch.claimExpiresAt)}
          />

          <InfoRow
            label="Aprobado por"
            value={batch.approvedBy.name || `Usuario #${batch.approvedBy.id}`}
          />

          <InfoRow
            label="Fecha de aprobación"
            value={formatDate(batch.approvedAt)}
          />

          <InfoRow label="Versión revisada" value={batch.programVersion} />
        </div>

        <div className="mt-4 rounded-xl bg-neutral-50 p-4">
          <p className="text-xs font-semibold text-neutral-600">
            Motivo de aprobación
          </p>

          <p className="mt-2 whitespace-pre-wrap break-words text-sm text-neutral-700">
            {batch.approvalReason}
          </p>
        </div>
      </section>

      {!summary.reconciled && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          Los créditos registrados no coinciden con el resumen de aprobación. Se
          requiere revisión administrativa.
        </div>
      )}

      {/* Credit status metrics */}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(({ label, value, Icon, color }) => (
          <article
            key={label}
            className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5"
          >
            <Icon size={23} className={color} />

            <p className="mt-3 text-xs text-neutral-500 sm:text-sm">{label}</p>

            <p className={`mt-2 text-3xl font-semibold ${color}`}>{value}</p>
          </article>
        ))}
      </div>

      {summary.pendingPastDeadline > 0 && (
        <div className="rounded-xl border border-[#E8D3A0] bg-[#FAF6EC] p-4 text-sm text-[#806330]">
          {summary.pendingPastDeadline}
          {" créditos pendientes han superado "}
          la fecha límite de inscripción. Su estado todavía requiere
          actualización.
        </div>
      )}

      {/* Application progress */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="font-semibold text-[#254F3B]">Progreso de aplicación</h2>

        <p className="mt-4 text-3xl font-semibold text-[#254F3B]">
          {summary.applicationPercent}%
        </p>

        <div
          role="progressbar"
          aria-label="Progreso de aplicación"
          aria-valuenow={summary.applicationPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-4 h-3 overflow-hidden rounded-full bg-neutral-100"
        >
          <div
            className="h-full rounded-full bg-[#254F3B]"
            style={{
              width: `${summary.applicationPercent}%`,
            }}
          />
        </div>

        <p className="mt-3 text-xs text-neutral-500">
          {summary.applied} de {summary.totalCredits} créditos aplicados
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-[#F0F2E9] p-4">
            <Users size={21} className="text-[#254F3B]" />

            <p className="mt-2 text-xs text-neutral-500">Clientes elegibles</p>

            <p className="mt-1 text-2xl font-semibold text-[#254F3B]">
              {summary.eligibleCustomers}
            </p>
          </div>

          <div className="rounded-xl bg-[#F0F2E9] p-4">
            <Flower size={21} className="text-[#254F3B]" />

            <p className="mt-2 text-xs text-neutral-500">Créditos aprobados</p>

            <p className="mt-1 text-2xl font-semibold text-[#254F3B]">
              {summary.totalCredits}
            </p>
          </div>
        </div>
      </section>

      {/* Financial summary */}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="font-semibold text-[#254F3B]">
          Resumen financiero histórico
        </h2>

        <p className="mt-4 text-xs text-neutral-500">
          Compras históricas elegibles
        </p>

        <p className="mt-2 text-3xl font-semibold text-[#254F3B]">
          {money(summary.totalQualifyingAmount)}
        </p>

        <div className="mt-5 divide-y divide-neutral-100">
          <InfoRow label="Ventas evaluadas" value={batch.salesEvaluated} />

          <InfoRow label="Ventas excluidas" value={batch.skippedSales} />

          <InfoRow
            label="Recompensas potenciales iniciales"
            value={batch.potentialRewards}
          />

          <InfoRow
            label="Exposición máxima inicial"
            value={money(summary.maximumInitialExposure)}
          />
        </div>

        <p className="mt-4 text-xs leading-relaxed text-neutral-500">
          Estos valores corresponden a la importación aprobada. No representan
          descuentos efectivamente utilizados.
        </p>
      </section>

      {/* Credit directory */}

      <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">
          Créditos históricos
        </h2>

        <div className="relative">
          <Search
            size={19}
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400"
          />

          <input
            type="search"
            value={query}
            maxLength={100}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="Buscar cliente o venta"
            aria-label="Buscar cliente o venta"
            className="min-h-12 w-full rounded-xl border border-neutral-300 bg-white py-3 pl-11 pr-3 text-sm outline-none focus:border-[#254F3B]"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {filters.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={filter === item.value}
              onClick={() => {
                setFilter(item.value);
                setPage(1);
              }}
              className={`rounded-full px-4 py-2 text-xs font-medium ${
                filter === item.value
                  ? "bg-[#254F3B] text-white"
                  : "bg-[#F0F2E9] text-[#254F3B]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-neutral-500">
          {filteredCredits.length}
          {" créditos encontrados"}
        </p>

        {visibleCredits.length === 0 ? (
          <div className="rounded-xl bg-neutral-50 px-4 py-8 text-center text-sm text-neutral-500">
            No se encontraron créditos.
          </div>
        ) : (
          <div className="divide-y divide-neutral-100">
            {visibleCredits.map((credit) => (
              <article key={credit.id} className="space-y-3 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/staff/customers/${credit.customerId}`}
                      prefetch={false}
                      className="break-words text-sm font-semibold text-[#254F3B]"
                    >
                      {credit.customer.name}
                    </Link>

                    <p className="mt-1 text-xs text-neutral-500">
                      Venta #{credit.saleId}
                      {" · "}
                      {calendarDate(credit.visitDate)}
                    </p>

                    <p className="mt-2 text-sm font-medium">
                      {money(credit.qualifyingAmount)}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${
                      credit.status === "APPLIED"
                        ? "bg-[#E8EDE3] text-[#254F3B]"
                        : credit.status === "PENDING" ||
                            credit.status === "REQUIRES_REVIEW"
                          ? "bg-[#FAF6EC] text-[#806330]"
                          : "bg-neutral-100 text-neutral-500"
                    }`}
                  >
                    {statusLabels[credit.status]}
                  </span>
                </div>

                {credit.appliedAt && (
                  <p className="text-xs text-neutral-500">
                    Aplicado: {formatDate(credit.appliedAt)}
                  </p>
                )}

                {credit.reviewReason && (
                  <p className="break-words rounded-lg bg-[#FAF6EC] p-3 text-xs text-[#806330]">
                    {credit.reviewReason}
                  </p>
                )}
              </article>
            ))}
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-neutral-200 pt-4">
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() => setPage(currentPage - 1)}
              className="rounded-lg border border-neutral-200 px-3 py-2 text-sm disabled:opacity-40"
            >
              Anterior
            </button>

            <span className="text-xs text-neutral-500">
              {currentPage} de {totalPages}
            </span>

            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(currentPage + 1)}
              className="rounded-lg border border-neutral-200 px-3 py-2 text-sm disabled:opacity-40"
            >
              Siguiente
            </button>
          </div>
        )}
      </section>

      {/* Administration */}

      <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-[#254F3B]">Administración</h2>

        <Link
          href="/admin/rewards/audit?category=history&period=month"
          prefetch={false}
          className="flex items-center gap-3 rounded-xl border border-neutral-200 p-4 text-sm font-medium text-[#254F3B]"
        >
          <ClipboardList size={21} className="shrink-0" />

          <span className="flex-1">Consultar auditoría</span>

          <ChevronRight size={19} />
        </Link>

        {replacementAvailable ? (
          <Link
            href={`/admin/rewards/history?replace=${batch.id}`}
            prefetch={false}
            className="flex w-full items-center gap-3 rounded-xl border border-neutral-200 p-4 text-sm font-medium text-[#254F3B]"
          >
            <CalendarDays size={21} />

            <span className="flex-1">Modificar fecha de lanzamiento</span>

            <ChevronRight size={19} />
          </Link>
        ) : (
          <button
            type="button"
            disabled
            className="flex w-full cursor-not-allowed items-center gap-3 rounded-xl border border-neutral-200 p-4 text-left text-sm text-neutral-500 opacity-60"
          >
            <CalendarDays size={21} />

            <span className="flex-1">Modificar fecha de lanzamiento</span>

            <LockKeyhole size={17} />
          </button>
        )}

        <p className="text-xs leading-relaxed text-neutral-500">
          Modificar la fecha de lanzamiento requerirá una nueva vista previa y
          aprobación administrativa.
        </p>
      </section>
    </div>
  );
}
