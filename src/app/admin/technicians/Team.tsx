"use client";
import { useState } from "react";
import {
  ChevronDown,
  ArrowUpRight,
  Search,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { money, dayLabel, normalize } from "@/lib/sales/report";
import type { Report } from "@/lib/admin/technicians";
type Row = Report["rows"][number] & { prior: number };
const options = {
  production: "Producción",
  commission: "Comisiones",
  tips: "Propinas",
  pending: "Comisión pendiente",
  customers: "Clientes",
  sales: "Ventas",
  average: "Ticket promedio",
};
type Metric = keyof typeof options;
const format = (k: Metric, n: number) =>
  k === "sales" || k === "customers" ? String(n) : money(n);
function Change({ value, before }: { value: number; before: number }) {
  const Icon = value > before ? ArrowUp : ArrowDown;
  if (!before || value === before)
    return (
      <span className="text-xs">
        {value === before ? "Sin cambio" : "Sin base previa"}
      </span>
    );
  return (
    <span
      className={
        "inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-xs font-bold " +
        (value > before
          ? "bg-emerald-50 text-emerald-800"
          : "bg-amber-50 text-amber-900")
      }
    >
      <Icon size={13} aria-hidden />
      {((value - before) / before).toLocaleString("es-CO", {
        style: "percent",
        maximumFractionDigits: 1,
        signDisplay: "always",
      })}
    </span>
  );
}
function Details({ r }: { r: Row }) {
  const [limit, more] = useState(5);
  return (
    <div className="space-y-4 border-t border-neutral-200 px-4 py-4 sm:px-6">
      <dl className="grid grid-cols-2 gap-3 rounded-xl bg-neutral-50 p-3 sm:grid-cols-4">
        {(Object.keys(options) as Metric[]).map((k) => (
          <div key={k}>
            <dt className="text-xs text-neutral-600">{options[k]}</dt>
            <dd className="break-words text-sm font-bold sm:text-base">
              {format(k, r[k])}
            </dd>
          </div>
        ))}
        <div>
          <dt className="text-xs text-neutral-600">Producción anterior</dt>
          <dd className="text-sm font-bold sm:text-base">{money(r.prior)}</dd>
        </div>
      </dl>
      {r.services.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-bold">Servicios más realizados</h3>
          <div className="flex flex-wrap gap-2">
            {r.services.slice(0, 3).map(([label, n]) => (
              <span
                key={label}
                className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-medium text-[#205943]"
              >
                {label} · <b>{n}</b>
              </span>
            ))}
          </div>
        </div>
      )}
      <h3 className="text-sm font-bold">
        Actividad por venta · {r.activity.length}
      </h3>
      {!r.activity.length && (
        <p className="text-sm text-neutral-500">
          Sin actividad en este período.
        </p>
      )}
      <div className="divide-y divide-neutral-200">
        {r.activity.slice(0, limit).map((a) => (
          <a
            key={a.id}
            className="block rounded-lg py-3 text-sm hover:bg-emerald-50 focus-visible:outline-[#205943] sm:px-2"
            href={"/sales?saleId=" + a.id}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{a.customer}</strong>
              <span className="inline-flex items-center font-semibold text-[#205943]">
                Venta #{a.id}
                <ArrowUpRight size={16} />
              </span>
            </div>
            <div className="text-xs text-neutral-600">
              {dayLabel(a.day)} · {a.time}
              {a.shared && " · Compartida"}
            </div>
            <p className="my-2">
              {a.items.join(" + ") ||
                (a.hasCommission
                  ? "Sin detalle de servicios asignados"
                  : "Solo propina")}
            </p>
            <div className="grid grid-cols-3 gap-1 text-xs text-neutral-600">
              {(
                [
                  ["Producción", a.production],
                  ["Comisión", a.commission],
                  ["Propina", a.tips],
                ] as const
              ).map(([label, n]) => (
                <div key={label}>
                  {label}
                  <b className="block break-words text-neutral-900 sm:text-sm">
                    {money(n)}
                  </b>
                </div>
              ))}
            </div>
          </a>
        ))}
      </div>
      {r.activity.length > limit && (
        <button
          className="min-h-11 w-full rounded-xl border border-neutral-300 text-sm font-bold text-[#205943] hover:bg-emerald-50"
          onClick={() => more(limit + 5)}
        >
          Ver más ventas
        </button>
      )}
    </div>
  );
}
export default function Team({
  report,
  prior,
  previousIssues,
}: {
  report: Omit<Report, "rows"> & { rows: Row[] };
  prior: Report["team"];
  previousIssues: number;
}) {
  const [metric, sort] = useState<Metric>("production"),
    [search, query] = useState(""),
    [expanded, open] = useState<number | null>(null);
  const { team, issues } = report;
  const rows = report.rows
    .filter((r) => normalize(r.name).includes(normalize(search)))
    .sort(
      (a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name, "es"),
    );
  const max = Math.max(1, ...report.rows.map((r) => r[metric]));
  return (
    <>
      <div className="grid gap-3 md:grid-cols-2">
        <section className="rounded-2xl bg-[#174c39] p-5 text-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-emerald-50">
              Producción del equipo
            </h2>
            <Change value={team.production} before={prior.production} />
          </div>
          <div className="my-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
            {money(team.production)}
          </div>
          <p className="text-sm text-[#f5dba1]">
            Período anterior · {money(prior.production)}
          </p>
        </section>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
          {(["sales", "customers", "commission", "tips"] as const).map((k) => (
            <div key={k}>
              <dt className="text-xs font-medium text-neutral-600">
                {options[k]}
              </dt>
              <dd className="break-words text-lg font-bold tracking-tight sm:text-xl">
                {format(k, team[k])}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      {(issues.length > 0 || previousIssues > 0) && (
        <aside className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
          Revisar ventas con varias fechas o sin comisión. Actual ·{" "}
          {issues.length}. Anterior · {previousIssues}. Las ventas con varias
          fechas se excluyen del cálculo.{" "}
          {issues.map((id) => (
            <a
              className="mr-2 font-bold underline"
              key={id}
              href={"/sales?saleId=" + id}
            >
              #{id}
            </a>
          ))}
        </aside>
      )}
      <section className="rounded-2xl border border-neutral-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <h2 className="text-lg font-bold tracking-tight">Por técnica</h2>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-neutral-300 px-3 focus-within:ring-2 focus-within:ring-[#205943]">
              <Search size={17} className="shrink-0 text-neutral-500" />
              <input
                type="search"
                value={search}
                onChange={(e) => query(e.target.value)}
                aria-label="Buscar técnica"
                placeholder="Buscar técnica"
                className="w-full min-w-0 outline-none sm:w-40"
              />
            </label>
            <select
              aria-label="Ordenar y comparar por"
              className="min-h-11 max-w-full rounded-xl border border-neutral-300 bg-white px-2 text-sm font-bold text-[#205943]"
              value={metric}
              onChange={(e) => sort(e.target.value as Metric)}
            >
              {Object.entries(options).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {!rows.length && (
          <p className="p-5 text-sm">No hay técnicas que coincidan.</p>
        )}
        {rows.map((r) => (
          <article key={r.id} className="border-t border-neutral-200">
            <button
              aria-expanded={expanded === r.id}
              onClick={() => open(expanded === r.id ? null : r.id)}
              className={
                "block w-full p-4 text-left focus-visible:outline-[#205943] active:bg-emerald-100 sm:px-6 " +
                (expanded === r.id ? "bg-emerald-50" : "hover:bg-neutral-50")
              }
            >
              <div className="flex items-center gap-3">
                <span className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-[#e4f0e9] font-bold text-[#205943] sm:flex">
                  {r.name
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((n) => n[0])
                    .join("")}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <strong className="break-words">
                      {r.name}
                      {!r.active && " · Inactiva"}
                    </strong>
                    <b className="text-[#205943]">
                      {format(metric, r[metric])}
                    </b>
                  </div>
                  <div className="my-2 h-1.5 overflow-hidden rounded-full bg-neutral-100">
                    <div
                      className="h-full rounded-full bg-[#297356]"
                      style={{ width: (100 * r[metric]) / max + "%" }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-neutral-600">
                    <span>
                      {r.sales} {r.sales === 1 ? "venta" : "ventas"} ·{" "}
                      {r.customers} {r.customers === 1 ? "cliente" : "clientes"}
                    </span>
                    {metric === "production" ? (
                      <Change value={r.production} before={r.prior} />
                    ) : (
                      <span>{options[metric]}</span>
                    )}
                  </div>
                </div>
                <ChevronDown
                  size={18}
                  className={
                    "shrink-0 text-[#205943] " +
                    (expanded === r.id ? "rotate-180" : "")
                  }
                />
              </div>
            </button>
            {expanded === r.id && <Details r={r} />}
          </article>
        ))}
      </section>
      <details className="rounded-xl bg-white p-4 text-sm text-neutral-600">
        <summary className="cursor-pointer font-bold text-[#205943]">
          Cómo se calculan los indicadores
        </summary>
        <p className="mt-2">
          Usamos la fecha del servicio. Producción es la base de comisión
          asignada a cada técnica. Puede diferir del cobro por descuentos y
          recompensas. El ticket individual divide esa producción entre sus
          ventas.
        </p>
        <p className="mt-2">
          Cada venta compartida cuenta una vez para el equipo y una vez por
          técnica participante. Las propinas incluyen efectivo ya entregado. Los
          servicios más realizados solo incluyen registros con asignación
          explícita.
        </p>
        <p className="mt-2">
          Las barras comparan el indicador con el valor más alto del equipo.
          Buscar una técnica mantiene los totales del equipo.
        </p>
      </details>
    </>
  );
}
