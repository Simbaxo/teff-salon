"use client";
import { useState } from "react";
import { money, methods, dayLabel } from "@/lib/sales/report";
import { breakEven, type FinanceData } from "@/lib/expenses/finance";
import type { View } from "./ExpensesWorkspace";
import { ArrowUpRight, ChevronRight, TriangleAlert } from "lucide-react";

const panel =
  "min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm md:p-5";
const title = "mb-3 text-lg font-bold tracking-tight";
const field =
  "mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-neutral-300 bg-white px-3 text-base font-semibold text-neutral-900 focus:outline-[#205943]";
const grid = "grid gap-4 md:grid-cols-2";
const link =
  "inline-flex min-h-11 items-center gap-1 text-sm font-bold text-[#205943] hover:underline";
const hint = "mt-3 text-sm leading-relaxed text-neutral-600";
function Row({
  label,
  n,
  strong = false,
}: {
  label: string;
  n: number;
  strong?: boolean;
}) {
  return (
    <div
      className={
        "flex flex-wrap items-center justify-between gap-x-2 border-b border-neutral-100 py-2.5 text-sm " +
        (strong ? "font-bold text-base" : "text-neutral-600")
      }
    >
      <span>{label}</span>
      <span
        className={
          "tabular-nums font-semibold " +
          (strong
            ? n < 0
              ? "text-red-700"
              : "text-[#205943]"
            : "text-neutral-900")
        }
      >
        {money(n)}
      </span>
    </div>
  );
}
function Bar({ n, max }: { n: number; max: number }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-neutral-100">
      <div
        className={
          "h-full rounded-full " + (n > max ? "bg-amber-600" : "bg-[#287457]")
        }
        style={{
          width: (max ? Math.min(100, (100 * n) / max) : n ? 100 : 0) + "%",
        }}
      />
    </div>
  );
}
type Props = {
  d: FinanceData;
  today: string;
  tab: View;
  go: (v: View) => void;
  mark: (dirty: boolean) => void;
  saved: (b: FinanceData["budget"]) => void;
};
export default function ExpensesDashboard(props: Props) {
  const { d, today, tab, go } = props;
  const { income: i, breakdown: b, flow: f, confirmed: c, projected: p } = d;
  const last = new Date(Date.UTC(+d.month.slice(0, 4), +d.month.slice(5), 0))
    .toISOString()
    .slice(0, 10);
  const days = Number(last.slice(-2));
  const history = d.month <= today.slice(0, 7) && (
    <a
      className={link}
      href={
        "/sales?from=" + d.month + "-01&to=" + (today < last ? today : last)
      }
    >
      Ver ventas del mes <ArrowUpRight size={16} />
    </a>
  );
  const byMethod = Object.entries(methods).map(([key, label]) => (
    <Row key={key} label={label} n={i.byMethod[key]} />
  ));
  const salaries = b.confirmedSalaries + b.provisionalSalaries;
  const costs = d.categories
    .filter((x) => x.spent)
    .sort((a, b) => b.spent - a.spent);
  const banner = (amount: number, label: string, note: string) => (
    <div className="rounded-2xl bg-[#174c39] p-5 text-white">
      <p className="text-sm font-semibold text-emerald-50">{label}</p>
      <p className="my-1 break-words text-3xl font-extrabold tracking-tight md:text-4xl">
        {money(amount)}
      </p>
      <p className="text-sm text-[#f3daa2]">{note}</p>
    </div>
  );
  if (tab === "Presupuesto") return <Budget {...props} />;
  if (tab === "Equilibrio")
    return <Calculator d={d} salaries={salaries} days={days} banner={banner} />;
  if (tab === "Conciliación") return <Reconcile d={d} />;
  if (tab === "Flujo")
    return (
      <section className={grid}>
        <div className="space-y-4">
          {banner(
            f.net,
            "Flujo operativo registrado",
            "Cobros menos salidas registradas en el mes",
          )}
          <article className={panel}>
            <h2 className={title}>Entradas</h2>
            {byMethod}
            <Row label="Cobros" n={i.paid} strong />
            <p className={hint}>
              Incluye propinas por Bold y transferencia. Excluye recargos Bold y
              propinas en efectivo.
            </p>
          </article>
        </div>
        <article className={panel}>
          <h2 className={title}>Salidas por fecha de pago</h2>
          <Row label="Gastos aprobados y pagados" n={f.expenses} />
          <Row label="Pagos de nómina registrados" n={f.payroll} />
          <Row label="Devoluciones" n={f.refunds} />
          <Row
            label="Total de salidas"
            n={f.payroll + f.expenses + f.refunds}
            strong
          />
          <p className={hint}>
            Flujo parcial según registros de TEFF. Excluye préstamos, traslados
            de caja y movimientos bancarios externos. La nómina incluye pagos
            manuales e históricos.
          </p>
          <Row label="Gastos de este mes sin pagar" n={d.unpaid} />
          <button className={link} onClick={() => go("Gastos")}>
            Ver gastos <ChevronRight size={16} />
          </button>
        </article>
      </section>
    );
  if (tab === "Ingresos") {
    const dates = Object.entries(i.days).sort(([a], [b]) => b.localeCompare(a));
    const max = Math.max(1, ...Object.values(i.days));
    return (
      <section className={grid}>
        <div className="space-y-4">
          {banner(
            i.sales,
            "Ventas después de descuentos",
            i.count + " ventas · " + i.customers + " clientes identificados",
          )}
          <article className={panel}>
            <Row label="Ticket promedio" n={i.average} />
            <Row label="Descuentos aplicados" n={i.discounts} />
            <Row label="Propinas" n={i.tips} />
            <Row label="Recargos Bold" n={i.fees} />
            {history}
          </article>
          <article className={panel}>
            <h2 className={title}>Cobros por medio</h2>
            {byMethod}
            <Row label="Total sin recargos" n={i.paid} strong />
            <button className={link} onClick={() => go("Conciliación")}>
              Conciliar pagos <ChevronRight size={16} />
            </button>
          </article>
        </div>
        <article className={panel}>
          <h2 className={title}>Ventas por día</h2>
          {!dates.length && <p>Sin ventas este mes.</p>}
          <div className="max-h-[32rem] overflow-auto pr-2">
            {dates.map(([date, n]) => (
              <a
                key={date}
                className="block pb-2 hover:bg-emerald-50"
                href={"/sales?from=" + date + "&to=" + date}
              >
                <Row label={dayLabel(date)} n={n} />
                <Bar n={n} max={max} />
              </a>
            ))}
          </div>
        </article>
      </section>
    );
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {(
          [
            ["Ingresos", "Ventas", i.sales, i.count + " ventas"],
            [
              "Gastos",
              "Gastos aprobados",
              b.approvedExpenses,
              d.pending + " por revisar",
            ],
            ["Flujo", "Flujo operativo", f.net, "Cobros y pagos"],
            [
              "Conciliación",
              "Diferencia en cobros",
              i.difference,
              i.exceptions.length + " ventas con diferencia",
            ],
          ] as const
        ).map(([v, l, n, note]) => (
          <button
            key={v}
            onClick={() => go(v)}
            className={
              "min-w-0 rounded-2xl border border-neutral-200 bg-white p-3 text-left shadow-sm hover:border-[#205943] active:scale-[.99] md:p-5"
            }
          >
            <span className="flex items-center justify-between text-sm text-neutral-600">
              {l}
              <ChevronRight size={16} />
            </span>
            <span className="my-1 block break-words text-[clamp(15px,4.3vw,24px)] font-bold tracking-tight">
              {money(n)}
            </span>
            <span
              className={
                "text-xs font-medium " +
                ((v === "Gastos" && d.pending) ||
                (v === "Conciliación" && i.exceptions.length)
                  ? "text-amber-800"
                  : "text-neutral-500")
              }
            >
              {note}
            </span>
          </button>
        ))}
      </div>
      <section className={grid}>
        <div className="space-y-3">
          {banner(
            p.estimatedProfit,
            "Utilidad estimada · incluye borradores",
            i.sales
              ? "Margen estimado del " +
                  p.profitMargin.toLocaleString("es-CO") +
                  " %"
              : "Sin ventas registradas",
          )}
          {!!d.warnings.length && (
            <aside className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <p className="flex items-center gap-2 font-bold">
                <TriangleAlert size={16} /> Nómina por revisar
              </p>
              {d.warnings.map((w) => (
                <p className="mt-1" key={w}>
                  {w}
                </p>
              ))}
              <a className={link} href="/admin/payroll">
                Ver nómina <ArrowUpRight size={16} />
              </a>
            </aside>
          )}
          <article className={panel}>
            <h2 className={title}>Estado de resultados</h2>
            <Row label="Ventas netas" n={i.sales} />
            <Row label="Comisiones" n={-b.technicianCommissions} />
            <Row label="Salarios confirmados" n={-b.confirmedSalaries} />
            <Row label="Bonos confirmados" n={-b.confirmedBonuses} />
            <Row label="Gastos aprobados" n={-b.approvedExpenses} />
            <Row label="Utilidad sin borradores" n={c.estimatedProfit} strong />
            <Row label="Salarios en borrador" n={-b.provisionalSalaries} />
            <Row label="Bonos en borrador" n={-b.provisionalBonuses} />
            <Row label="Utilidad estimada" n={p.estimatedProfit} strong />
            <p className={hint}>
              Sin propinas ni recargos Bold. La nómina se distribuye por días y
              los gastos se reconocen por fecha del gasto.
            </p>
          </article>
        </div>
        <article className={panel}>
          <h2 className={title}>Gastos por categoría</h2>
          {!costs.length && <p>Sin gastos aprobados.</p>}
          {costs.map((x) => (
            <div className="mb-3" key={x.id}>
              <Row label={x.name} n={x.spent} />
              <Bar n={x.spent} max={b.approvedExpenses} />
            </div>
          ))}
          <Row label="Total aprobado" n={b.approvedExpenses} strong />
          <Row label="Por pagar" n={d.unpaid} />
          <div className="flex flex-wrap justify-between gap-2">
            <button className={link} onClick={() => go("Presupuesto")}>
              Ver presupuesto <ChevronRight size={16} />
            </button>
            <button className={link} onClick={() => go("Equilibrio")}>
              Calcular equilibrio <ChevronRight size={16} />
            </button>
          </div>
        </article>
      </section>
    </>
  );
}

function Reconcile({ d }: { d: FinanceData }) {
  const [values, set] = useState<Record<string, string>>({});
  const i = d.income;
  return (
    <section className={grid}>
      <article className={panel}>
        <h2 className={title}>Verificación interna</h2>
        <Row label="Ventas" n={i.sales} />
        <Row label="Propinas electrónicas" n={i.tips - i.cashTips} />
        <Row label="Esperado sin recargos" n={i.sales + i.tips - i.cashTips} />
        <Row label="Registrado sin recargos" n={i.paid} />
        <Row label="Diferencia" n={i.difference} strong />
        <p className={hint}>
          {!i.count
            ? "Sin ventas."
            : i.exceptions.length
              ? i.exceptions.length + " ventas con diferencias"
              : "Todas las ventas coinciden con sus pagos."}
        </p>
        {i.exceptions.map((v) => (
          <a
            key={v.id}
            href={"/sales?saleId=" + v.id}
            className="block hover:bg-amber-50"
          >
            <Row label={"Revisar venta #" + v.id + " ↗"} n={v.difference} />
          </a>
        ))}
      </article>
      <article className={panel}>
        <h2 className={title}>Comparar con comprobantes</h2>
        <p className={hint}>
          Ingresa el total cobrado por cada medio. Para Bold usa el total del
          datáfono con recargo. Para efectivo usa cobros de ventas sin propinas
          ni base de caja.
        </p>
        {Object.entries(methods).map(([k, label]) => {
          const expected = i.byMethod[k] + (k === "BOLD" ? i.fees : 0);
          const v = values[k] || "";
          return (
            <label key={k} className="mt-4 block text-sm">
              <span className="flex flex-wrap justify-between font-semibold">
                <span>{label}</span>
                <span>{money(expected)}</span>
              </span>
              <input
                inputMode="numeric"
                placeholder="Total verificado en COP"
                className={field}
                value={v}
                onChange={(e) =>
                  set({
                    ...values,
                    [k]: e.target.value.replace(/\D/g, "").slice(0, 12),
                  })
                }
              />
              {v && (
                <span
                  className={
                    +v === expected ? "text-emerald-800" : "text-amber-800"
                  }
                >
                  {+v === expected
                    ? "Coincide"
                    : "Diferencia " + money(+v - expected)}
                </span>
              )}
            </label>
          );
        })}
        <p className={hint}>
          Comparación temporal. Se borra al salir y no modifica las ventas.
        </p>
      </article>
    </section>
  );
}

function Budget({ d, saved, mark }: Props) {
  const [limits, set] = useState(d.budget.limits),
    [busy, lock] = useState(false),
    [message, notify] = useState("");
  const total = Object.values(limits).reduce((sum, n) => sum + n, 0);
  const covered = d.categories
    .filter((x) => limits[x.id] != null)
    .reduce((s, x) => s + x.spent, 0);
  async function save() {
    lock(true);
    notify("");
    try {
      const response = await fetch("/api/admin/expenses/budget", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          month: d.month,
          revision: d.budget.revision,
          limits,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        notify(result.error || "No se pudo guardar.");
        return;
      }
      saved({ limits, revision: result.revision });
      mark(false);
      notify("Presupuesto guardado.");
    } catch {
      notify(
        "No se pudo confirmar el guardado. Recarga antes de volver a intentar.",
      );
    } finally {
      lock(false);
    }
  }
  return (
    <section className={panel}>
      <h2 className={title}>Presupuesto mensual · {d.month}</h2>
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          ["Presupuestado", total],
          ["Disponible en categorías con límite", total - covered],
          ["Gastos sin presupuesto", d.confirmed.operatingExpenses - covered],
        ].map(([label, n]) => (
          <div className="rounded-xl bg-neutral-100 p-3 text-sm" key={label}>
            {label}
            <strong
              className={
                "block text-xl " + (+n < 0 ? "text-red-700" : "text-[#205943]")
              }
            >
              {money(+n)}
            </strong>
          </div>
        ))}
      </div>
      <p className={hint}>
        Solo gastos aprobados. Deja en blanco las categorías sin límite. Usa
        cero si no debes gastar.
      </p>
      {d.categories
        .filter(
          (x) =>
            x.active ||
            x.spent ||
            limits[x.id] != null ||
            d.budget.limits[x.id] != null,
        )
        .map((x) => {
          const max = limits[x.id];
          return (
            <label
              className="grid items-center gap-3 border-b border-neutral-100 py-3 sm:grid-cols-2"
              key={x.id}
            >
              <div className="space-y-1 text-sm">
                <b>{x.name}</b>
                <p>
                  {money(x.spent)} gastados{" "}
                  {max != null &&
                    (x.spent > max ? (
                      <strong className="text-red-700">
                        {" "}
                        · Exceso de {money(x.spent - max)}
                      </strong>
                    ) : (
                      " · Quedan " + money(max - x.spent)
                    ))}
                </p>
                {max != null && <Bar n={x.spent} max={max} />}
              </div>
              <input
                className={field}
                disabled={busy}
                placeholder="Sin límite"
                inputMode="numeric"
                value={max ?? ""}
                onChange={(e) => {
                  const next = { ...limits },
                    n = e.target.value;
                  if (!/^\d{0,11}$/.test(n)) {
                    notify("Ingresa hasta 11 dígitos sin separadores.");
                    return;
                  }
                  if (n) next[x.id] = Number(n);
                  else delete next[x.id];
                  set(next);
                  mark(true);
                  notify("");
                }}
              />
            </label>
          );
        })}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          disabled={busy || !d.categories.length}
          className="rounded-xl bg-[#205943] px-5 py-3 font-bold text-white hover:bg-[#133d2d] disabled:opacity-50"
          onClick={save}
        >
          {busy ? "Guardando…" : "Guardar presupuesto"}
        </button>
        <span role="status">{message}</span>
      </div>
    </section>
  );
}

function Calculator({
  d,
  salaries,
  days,
  banner,
}: {
  d: FinanceData;
  salaries: number;
  days: number;
  banner: (amount: number, label: string, note: string) => React.ReactNode;
}) {
  const rate = d.income.sales
    ? Math.round((10000 * d.breakdown.technicianCommissions) / d.income.sales) /
      100
    : 50;
  const initial = [d.recurring, salaries, 0, rate, 0, days].map(String);
  const [values, set] = useState(initial);
  const [base, pay, other, commission, variable, open] = values.map(Number);
  const result =
    values.every((x) => x !== "") &&
    [base, pay, other].every((n) => Number.isSafeInteger(n) && n >= 0) &&
    open <= days
      ? breakEven(base + pay + other, commission, variable, open)
      : null;
  const gap = result ? Math.max(0, result.monthly - d.income.sales) : 0;
  return (
    <section className={grid}>
      <article className={panel}>
        <h2 className={title}>Punto de equilibrio</h2>
        <p className={hint}>
          Simula las ventas necesarias para cubrir el mes. Los cambios aquí son
          temporales.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {[
            "Gastos recurrentes",
            "Salarios del mes",
            "Otros costos fijos",
            "Comisión (%)",
            "Otros variables (%)",
            "Días de atención",
          ].map((l, k) => (
            <label key={l} className="min-w-0 text-sm font-semibold">
              {l}
              <input
                type="number"
                className={field}
                min={0}
                step={k === 3 || k === 4 ? 0.01 : 1}
                value={values[k]}
                onChange={(e) =>
                  set(values.map((v, j) => (j === k ? e.target.value : v)))
                }
              />
              {k < 3 && (
                <span className="text-xs text-neutral-500">
                  {money(+values[k])}
                </span>
              )}
            </label>
          ))}
        </div>
        <button className={link} onClick={() => set(initial)}>
          Restablecer valores
        </button>
      </article>
      <div className="space-y-4">
        {result ? (
          <>
            {banner(
              result.monthly,
              "Ventas necesarias al mes",
              money(result.daily) + " por día de atención",
            )}
            <article className={panel}>
              <Row label="Ventas registradas" n={d.income.sales} />
              <Row label="Falta para cubrir costos" n={gap} strong />
              <Bar
                n={Math.min(d.income.sales, result.monthly)}
                max={result.monthly}
              />
            </article>
          </>
        ) : (
          <p role="alert" className="rounded-xl bg-amber-50 p-4">
            Usa pesos enteros positivos o cero, entre 1 y {days} días y
            porcentajes que sumen menos de 100 %.
          </p>
        )}
        <article className={panel}>
          <h3 className="font-bold">Supuestos iniciales</h3>
          <p className={hint}>
            Plantillas recurrentes activas y salarios registrados, incluidos los
            borradores. Comisión{" "}
            {d.income.sales
              ? "según las ventas del mes"
              : "inicial del 50 % por falta de ventas"}
            . Se incluyen todos los días del mes.
          </p>
          <p className={hint}>
            Ajusta los salarios para cubrir el mes completo. Agrega solo costos
            que no estén ya incluidos, como insumos o bonos.
          </p>
        </article>
      </div>
    </section>
  );
}
