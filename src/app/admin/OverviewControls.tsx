import Link from "next/link";
import { periods, type selection } from "@/lib/admin/summary";
import { dayLabel, money } from "@/lib/sales/report";
import { ArrowUpRight } from "lucide-react";
export const panel =
  "rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5";
export const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#bb8932] active:translate-y-px";
export function PeriodPicker({
  value,
  today,
  heading = "Resumen",
  path = "/admin",
}: {
  value: ReturnType<typeof selection>;
  today: string;
  heading?: string;
  path?: string;
}) {
  const { period, current, previous, invalid } = value;
  function label(range: typeof current) {
    return (
      dayLabel(range.from) +
      (range.from === range.to ? "" : " – " + dayLabel(range.to))
    );
  }
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          {heading}
        </h1>
        <nav
          aria-label="Período"
          className="flex w-full gap-1 rounded-2xl bg-neutral-200/80 p-1 sm:w-auto"
        >
          {Object.entries(periods).map(([k, l]) => (
            <Link
              key={k}
              prefetch={false}
              scroll={false}
              href={
                path +
                "?period=" +
                k +
                (k === "custom"
                  ? "&from=" + current.from + "&to=" + current.to
                  : "")
              }
              aria-current={period === k ? "page" : undefined}
              className={
                focus +
                " flex min-h-11 flex-1 items-center justify-center rounded-xl px-1 text-sm font-semibold sm:px-4 " +
                (period === k
                  ? "bg-white text-[#205943] shadow-sm underline decoration-2 underline-offset-4"
                  : "text-neutral-600 hover:bg-white/70")
              }
            >
              {l}
            </Link>
          ))}
        </nav>
      </div>
      {period === "custom" && (
        <form
          key={current.from + current.to}
          className="flex flex-wrap items-end gap-2"
        >
          <input type="hidden" name="period" value="custom" />
          {(["from", "to"] as const).map((k) => (
            <label className="min-w-0 flex-1 text-sm font-semibold" key={k}>
              {k === "from" ? "Desde" : "Hasta"}
              <input
                required
                type="date"
                name={k}
                min="2000-01-01"
                max={today}
                defaultValue={current[k]}
                className="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-neutral-300 bg-white px-2 text-base"
              />
            </label>
          ))}
          <button className="min-h-11 rounded-xl bg-[#205943] px-4 font-bold text-white">
            Aplicar
          </button>
        </form>
      )}
      {invalid && (
        <p role="alert" className="text-amber-900">
          Elige un rango de hasta 366 días que termine a más tardar hoy. Se
          muestra el mes actual.
        </p>
      )}
      <p className="text-sm font-semibold">
        {label(current)}{" "}
        <span className="block font-normal text-neutral-600 sm:inline">
          {" "}
          · Comparado con {label(previous)}
        </span>
      </p>
    </section>
  );
}
export function Metric({
  label,
  value,
  prior,
  href,
  count = false,
  hero = false,
}: {
  label: string;
  value: number;
  prior: number;
  href: string;
  count?: boolean;
  hero?: boolean;
}) {
  const change = value - prior;
  const diff =
    prior > 0
      ? (Math.abs(change) / prior).toLocaleString("es-CO", {
          style: "percent",
          maximumFractionDigits: 1,
        })
      : count
        ? Math.abs(change)
        : money(Math.abs(change));
  return (
    <Link
      prefetch={false}
      href={href}
      className={
        focus +
        " group block min-w-0 rounded-2xl border p-3 shadow-sm transition sm:p-5 " +
        (hero
          ? "border-[#164632] bg-[#164632] text-white hover:bg-[#205943]"
          : "border-neutral-200 bg-white hover:border-[#205943]")
      }
    >
      <div className="flex items-center justify-between gap-1 text-sm font-semibold">
        {label}
        <ArrowUpRight
          aria-hidden
          size={16}
          className="shrink-0 opacity-70 group-hover:opacity-100"
        />
      </div>
      <p className="mt-2 break-words text-lg font-bold tracking-tight tabular-nums sm:text-2xl">
        {count ? value : money(value)}
      </p>
      <p
        className={
          "mt-1 text-xs " + (hero ? "text-[#f5dda8]" : "text-neutral-600")
        }
      >
        {change === 0 ? "Sin cambio" : (change > 0 ? "+" : "−") + diff}{" "}
        <span className="sr-only">frente al período anterior</span>
      </p>
    </Link>
  );
}
