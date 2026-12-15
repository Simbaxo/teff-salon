"use client";
import { useState, useEffect } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChartColumn,
  ReceiptText,
  CalendarSync,
  Scale,
  Wallet,
  Calculator,
  ArrowLeftRight,
  TrendingUp,
} from "lucide-react";
import { validMonth, type FinanceData } from "@/lib/expenses/finance";
import ExpensesDashboard from "./ExpensesDashboard";
import ExpenseManager from "./ExpenseManager";
import RecurringExpenseManager from "./RecurringExpenseManager";

const tabs = [
  ["Resumen", ChartColumn],
  ["Ingresos", TrendingUp],
  ["Gastos", ReceiptText],
  ["Recurrentes", CalendarSync],
  ["Flujo", ArrowLeftRight],
  ["Presupuesto", Wallet],
  ["Conciliación", Scale],
  ["Equilibrio", Calculator],
] as const;
export type View = (typeof tabs)[number][0];
const button =
  "min-h-11 cursor-pointer rounded-xl border border-neutral-200 bg-white px-3 font-semibold text-[#205943] hover:bg-emerald-50 active:scale-95 disabled:opacity-40";
export default function ExpensesWorkspace({ today }: { today: string }) {
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current),
    [tab, setTab] = useState<View>("Resumen"),
    [refreshKey, refresh] = useState(0);
  const [data, report] = useState<FinanceData | null>(null),
    [error, fail] = useState(false);
  const [dirty, mark] = useState(false);
  const [year, m] = month.split("-").map(Number);
  const offset = (delta: number) =>
    new Date(Date.UTC(year, m - 1 + delta, 1)).toISOString().slice(0, 7);
  function go(next: View, date = month) {
    if (!validMonth(date) || (next === tab && date === month)) return;
    if (
      dirty &&
      !confirm("Hay cambios sin guardar en el presupuesto. ¿Descartarlos?")
    )
      return;
    mark(false);
    setTab(next);
    setMonth(date);
  }
  const manager = tab === "Gastos" || tab === "Recurrentes";
  useEffect(() => {
    if (manager) {
      report(null);
      return;
    }
    const controller = new AbortController();
    fail(false);
    fetch("/api/admin/expenses/profit-loss?month=" + month, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = await r.json();
        if (!controller.signal.aborted) report(d);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [month, refreshKey, manager]);
  const changed = () => refresh((n) => n + 1);
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 py-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.18em] text-[#205943]">
            TEFF · Administración
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight">Finanzas</h1>
        </div>
        <div className="flex max-w-full items-center gap-1.5 text-sm">
          <button
            className={button}
            aria-label="Mes anterior"
            disabled={!validMonth(offset(-1))}
            onClick={() => go(tab, offset(-1))}
          >
            <ChevronLeft size={16} />
          </button>
          <input
            className={button + " min-w-0 w-40 [color-scheme:light]"}
            aria-label="Mes de Finanzas"
            type="month"
            value={month}
            min="2000-01"
            max="2099-12"
            onChange={(e) => go(tab, e.target.value)}
          />
          <button
            className={button}
            aria-label="Mes siguiente"
            disabled={!validMonth(offset(1))}
            onClick={() => go(tab, offset(1))}
          >
            <ChevronRight size={16} />
          </button>
          {month !== current && (
            <button className={button} onClick={() => go(tab, current)}>
              Actual
            </button>
          )}
        </div>
      </header>
      <nav
        aria-label="Finanzas"
        className="grid grid-cols-4 gap-1 rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-sm lg:grid-cols-8"
      >
        {tabs.map(([name, Icon]) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => go(name)}
            className={
              "flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl text-[clamp(9px,2.7vw,14px)] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#205943] active:scale-95 " +
              (tab === name
                ? "bg-[#205943] text-white shadow-[inset_0_-3px_0_#e5c780]"
                : "text-neutral-600 hover:bg-emerald-50")
            }
          >
            <Icon size={18} />
            {name}
          </button>
        ))}
      </nav>
      {tab === "Gastos" ? (
        <ExpenseManager
          key={month}
          month={month}
          refreshKey={refreshKey}
          onFinancialChange={changed}
        />
      ) : tab === "Recurrentes" ? (
        <RecurringExpenseManager
          key={month}
          month={month}
          onFinancialChange={changed}
        />
      ) : error ? (
        <p role="alert">
          No se pudo cargar el informe.{" "}
          <button onClick={changed} className={button}>
            Reintentar
          </button>
        </p>
      ) : data?.month === month ? (
        <ExpensesDashboard
          key={month}
          d={data}
          today={today}
          tab={tab}
          go={go}
          mark={mark}
          saved={(budget) =>
            report((current) =>
              current === data ? { ...data, budget } : current,
            )
          }
        />
      ) : (
        <p role="status">Cargando el mes…</p>
      )}
    </>
  );
}
