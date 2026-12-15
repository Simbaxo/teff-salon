import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { getTeffToday, addTeffDays } from "@/lib/datetime";
import {
  money,
  methods,
  monday,
  dayLabel,
  validDate,
} from "@/lib/sales/report";
import type { report } from "@/lib/sales/history";
import { panel, btn, field, Tags, Row, useData, primary } from "./ui";
import { Download, Search, SlidersHorizontal } from "lucide-react";
type Result = Awaited<ReturnType<typeof report>> & {
  days: Record<string, { count: number; total: number }>;
  previous: { sales: number } | null;
  page: number;
  pages: number;
};
export function History({
  owner,
  open,
  revision,
  active,
}: {
  owner: boolean;
  open: (n: number) => void;
  revision: number;
  active: boolean;
}) {
  const today = getTeffToday(),
    yesterday = addTeffDays(today, -1),
    mon = monday(today);
  const params = useSearchParams();
  const a = params.get("from") || "", b = params.get("to") || "";
  const preset = validDate(a) && validDate(b) && a <= b && b <= today && addTeffDays(a, 365) >= b;
  const [range, select] = useState(preset ? "Rango" : "Hoy"),
    [start, setStart] = useState(preset ? a : today),
    [end, setEnd] = useState(preset ? b : today);
  const [filters, apply] = useState(""),
    [page, go] = useState(1),
    [compare, toggle] = useState(false),
    [refresh, retry] = useState(0);
  const ranges: Record<string, string[]> = {
    Hoy: [today, today],
    Ayer: [yesterday, yesterday],
    "Esta semana": [mon, today],
    "Semana anterior": [addTeffDays(mon, -7), addTeffDays(mon, -1)],
    "Este mes": [today.slice(0, 7) + "-01", today],
    Rango: [start, end],
  };
  const [from, to] = ranges[range];
  const valid = validDate(from) && validDate(to) && from <= to;
  const url = "/api/sales/history?from=" + from + "&to=" + to + "&" + filters;
  const { data: d, error } = useData<Result>(
    valid && active
      ? url + "&page=" + page + (compare ? "&compare=1" : "")
      : "",
    revision + refresh,
  );
  const summary = d?.summary;
  const f = new URLSearchParams(filters);
  const options = (
    name: string,
    label: string,
    list: [string | number, string][],
  ) => {
    if (f.get(name) && !list.some(([id]) => String(id) === f.get(name)))
      list.push([f.get(name)!, label + " · sin resultados"]);
    return (
      <select
        aria-label={label}
        className={field}
        name={name}
        defaultValue={f.get(name) || ""}
      >
        <option value="">{label}</option>
        {list.map(([id, n]) => (
          <option key={id} value={id}>
            {n}
          </option>
        ))}
      </select>
    );
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {Object.keys(ranges).map((r) => (
          <button
            key={r}
            className={btn}
            aria-pressed={range === r}
            onClick={() => {
              select(r);
              go(1);
            }}
          >
            {r}
          </button>
        ))}
      </div>
      {range === "Rango" && (
        <div className="grid grid-cols-2 gap-2">
          {[start, end].map((v, i) => (
            <label className="min-w-0 text-sm" key={i}>
              {i ? "Hasta" : "Desde"}
              <input
                type="date"
                className={field}
                value={v}
                onChange={(e) => {
                  (i ? setEnd : setStart)(e.target.value);
                  go(1);
                }}
              />
            </label>
          ))}
        </div>
      )}
      <form
        key={filters + "|" + range + "|" + from + to + "|" + Boolean(d)}
        className={
          panel + " sticky top-1 z-10 max-h-[75dvh] overflow-auto !p-3"
        }
        onSubmit={(e) => {
          e.preventDefault();
          const p = new URLSearchParams();
          new FormData(e.currentTarget).forEach((v, k) => {
            if (String(v).trim()) p.set(k, String(v).trim());
          });
          apply(p.toString());
          go(1);
          e.currentTarget.querySelector("details")?.removeAttribute("open");
        }}
      >
        <div className="flex items-center gap-2">
          <input
            className={field}
            name="q"
            aria-label="Buscar ventas"
            placeholder="Cliente, teléfono, reserva o venta"
            defaultValue={f.get("q") || ""}
          />
          <button className={primary} aria-label="Buscar">
            <Search size={18} />
          </button>
        </div>
        <details>
          <summary className="cursor-pointer pt-3 text-sm font-semibold text-[#1f5a43]">
            <SlidersHorizontal size={16} className="mr-1 inline" /> Filtros
            avanzados {f.size > 0 && "(" + f.size + ")"}
          </summary>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {options("tech", "Todas las técnicas", d?.staff.slice() || [])}
            {options("method", "Todos los pagos", Object.entries(methods))}
            {options(
              "category",
              "Todas las categorías",
              [...new Set(d?.services.map((x) => x[1]).filter(Boolean))].map(
                (v) => [v, v],
              ),
            )}
            {options(
              "service",
              "Todos los servicios",
              d?.services.map(([s]) => [s, s]) || [],
            )}
            {Object.entries({
              tips: "Con propina",
              discount: "Con descuento",
              mixed: "Pagos mixtos",
              group: "Cobros grupales",
              historical: "Históricas",
            }).map(([k, l]) => (
              <label
                className="flex min-h-10 items-center gap-2 text-sm"
                key={k}
              >
                <input
                  type="checkbox"
                  className="size-5 accent-[#1f5a43]"
                  name={k}
                  defaultChecked={f.has(k)}
                />
                {l}
              </label>
            ))}
            <button className={primary}>Aplicar filtros</button>
          </div>
        </details>
        {filters && (
          <button
            type="button"
            onClick={() => {
              apply("");
              go(1);
            }}
            className="mt-2 text-sm font-semibold underline"
          >
            Limpiar filtros
          </button>
        )}
      </form>
      {!valid ? (
        <p role="alert">Selecciona un rango de fechas válido.</p>
      ) : error ? (
        <button className={btn} onClick={() => retry(refresh + 1)}>
          {error} Reintentar
        </button>
      ) : !d || !summary ? (
        <p>Consultando ventas…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              {dayLabel(from)}
              {to !== from && " – " + dayLabel(to)}
            </span>
            {owner && (
              <div className="flex gap-2">
                <button
                  className={btn}
                  aria-pressed={compare}
                  onClick={() => toggle(!compare)}
                >
                  Comparar
                </button>
                <a href={url + "&excel=1"} className={btn}>
                  <Download size={16} /> Excel
                </a>
              </div>
            )}
          </div>
          {(f.has("tech") ||
            f.has("service") ||
            f.has("category") ||
            f.has("method")) && (
            <p className="text-sm">
              Se muestran los importes completos de las ventas que coinciden con
              el filtro.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {[
              ["Ventas netas", money(summary.sales)],
              ["Transacciones", summary.count],
              ["Clientes únicos", summary.customers],
              ["Ticket promedio", money(summary.average)],
            ].map(([l, v], i) => (
              <div
                key={l}
                className={
                  panel + " !p-3 " + (!i ? "!bg-[#1f5a43] text-white" : "")
                }
              >
                <p className="text-xs font-medium">{l}</p>
                <strong className="mt-1 block break-words text-lg tracking-tight sm:text-2xl">
                  {v}
                </strong>
              </div>
            ))}
          </div>
          {d.previous && (
            <p className="text-sm">
              Período anterior de igual duración · {money(d.previous.sales)} ·
              Variación {money(summary.sales - d.previous.sales)}
            </p>
          )}
          <details className={panel}>
            <summary className="cursor-pointer font-bold text-[#1f5a43]">
              Resumen de pagos{" "}
              {summary.difference !== 0 && " · Revisar diferencia"}
            </summary>
            <div className="mt-3">
              {Object.entries(summary.byMethod).map(([m, n]) => (
                <Row
                  key={m}
                  label={m === "BOLD" ? "Bold sin recargo" : methods[m] || m}
                  value={n}
                />
              ))}
              <Row label="Recargo Bold" value={summary.fees} />
              <hr className="my-2 border-neutral-200" />
              <Row
                label="Total cobrado con recargos"
                value={summary.paid + summary.fees}
              />
              <Row
                label="Propinas electrónicas incluidas"
                value={summary.tips - summary.cashTips}
              />
              <Row
                label="Propinas directas en efectivo"
                value={summary.cashTips}
              />
              <Row label="Descuentos" value={summary.discounts} />
              <Row
                label="Diferencia de conciliación"
                value={summary.difference}
              />
            </div>
          </details>
          {d.rows.length === 0 && (
            <p className={panel}>No hay ventas para esta búsqueda.</p>
          )}
          {[...new Set(d.rows.map((s) => s.day))].map((day) => (
            <details open key={day + page} className="group/day">
              <summary className="cursor-pointer py-2 text-sm font-bold text-[#1f5a43]">
                {dayLabel(day)} · {d.days[day].count} ·{" "}
                {money(d.days[day].total)}
              </summary>
              {d.rows
                .filter((s) => s.day === day)
                .map((s) => (
                  <button
                    key={s.id}
                    onClick={() => open(s.id)}
                    className={
                      panel +
                      " mb-2 block w-full text-left hover:border-emerald-700"
                    }
                  >
                    <div className="flex flex-wrap justify-between gap-2 font-bold">
                      <span>
                        {s.customers.map((c) => c.name).join(", ") || "Cliente"}
                      </span>
                      <span className="text-[#1f5a43]">
                        {money(s.finalTotal)}
                      </span>
                    </div>
                    <p className="mb-2 text-xs text-neutral-600">
                      {s.time} · Venta #{s.id}{" "}
                      {s.bookings.map((n) => " · Reserva #" + n)}
                    </p>
                    {s.items.map((i) => (
                      <p className="text-sm" key={i.id}>
                        {i.itemType === "ADDON" ? "+ " : ""}
                        {i.itemName} ·{" "}
                        {i.employee?.name ||
                          s.techs.map((t) => t.name).join(", ")}{" "}
                        · {money(i.unitPrice)}
                      </p>
                    ))}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <Tags s={s} />
                      <span className="text-sm font-semibold text-[#1f5a43]">
                        Ver detalle ›
                      </span>
                    </div>
                  </button>
                ))}
            </details>
          ))}
          {d.pages > 1 && (
            <div className="flex items-center justify-between text-sm">
              <button
                className={btn}
                disabled={d.page === 1}
                onClick={() => {
                  go(d.page - 1);
                  window.scrollTo(0, 0);
                }}
              >
                Anterior
              </button>
              {d.page} / {d.pages}
              <button
                className={btn}
                disabled={d.page === d.pages}
                onClick={() => {
                  go(d.page + 1);
                  window.scrollTo(0, 0);
                }}
              >
                Siguiente
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
