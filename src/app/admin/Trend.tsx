"use client";
import { useState } from "react";
import { money } from "@/lib/sales/report";
import type { Summary } from "@/lib/admin/summary";
export function Trend({ points }: { points: Summary["points"] }) {
  const [metric, set] = useState<"sales" | "profit">("sales");
  const [index, pick] = useState(points.length - 1);
  const selected = points[index] ?? points.at(-1)!;
  const values = points.map((p) => p[metric]),
    max = Math.max(0, ...values),
    min = Math.min(0, ...values),
    range = max - min || 1;
  const base = (100 * -min) / range;
  const label = (s: string) =>
    new Date((s.length === 7 ? s + "-01" : s) + "T12:00Z").toLocaleDateString(
      "es-CO",
      {
        month: "short",
        day: s.length === 7 ? undefined : "numeric",
        year: s.length === 7 ? "numeric" : undefined,
        timeZone: "UTC",
      },
    );
  return (
    <section className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Evolución</h2>
        <div className="flex gap-1 rounded-xl bg-neutral-100 p-1">
          {(["sales", "profit"] as const).map((m) => (
            <button
              key={m}
              aria-pressed={metric === m}
              onClick={() => set(m)}
              className="min-h-10 cursor-pointer rounded-lg px-3 text-sm font-bold text-neutral-600 hover:underline aria-pressed:bg-[#205943] aria-pressed:text-white"
            >
              {m === "sales" ? "Ventas" : "Utilidad"}
            </button>
          ))}
        </div>
      </div>
      <div
        aria-live="polite"
        className="my-3 flex flex-wrap items-baseline gap-x-3"
      >
        <strong className="text-xl">{money(selected[metric])}</strong>
        <span className="text-sm text-neutral-600">
          {label(selected.label)} · {selected.count}{" "}
          {selected.count === 1 ? "venta" : "ventas"}
        </span>
      </div>
      <div className="relative flex h-36 gap-px bg-[linear-gradient(#eee_1px,transparent_1px)] bg-size-[100%_25%]">
        <span
          className="absolute inset-x-0 border-t border-neutral-400"
          style={{ bottom: base + "%" }}
        />
        {points.map((p, i) => (
          <button
            key={p.label}
            onClick={() => pick(i)}
            onFocus={() => pick(i)}
            onMouseEnter={() => pick(i)}
            aria-label={label(p.label) + " " + money(p[metric])}
            aria-pressed={selected === p}
            className="relative min-w-0 flex-1 cursor-pointer rounded-sm hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-[#205943]"
          >
            <span
              className={
                "absolute left-1/2 w-[78%] max-w-14 -translate-x-1/2 rounded-sm " +
                (selected === p
                  ? "bg-[#205943]"
                  : p[metric] < 0
                    ? "bg-rose-300"
                    : "bg-[#a8cdbc]")
              }
              style={{
                bottom: base + (Math.min(0, p[metric]) / range) * 100 + "%",
                height: (Math.abs(p[metric]) / range) * 100 + "%",
                minHeight: 2,
              }}
            />
          </button>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-neutral-600">
        <span>{label(points[0].label)}</span>
        {points.length > 1 && <span>{label(points.at(-1)!.label)}</span>}
      </div>
    </section>
  );
}
