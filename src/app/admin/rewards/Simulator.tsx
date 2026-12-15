"use client";
import { useState } from "react";
import { scenario } from "@/lib/loyalty/owner-insights";
import type { LoyaltyDiscountTerms } from "@/lib/loyalty/types";
export default function Simulator({
  plans,
}: {
  plans: LoyaltyDiscountTerms[];
}) {
  const [index, select] = useState(0);
  const terms = plans[index];
  const [values, set] = useState([
    "130000",
    "10",
    String(terms.discountPercent),
    "50",
  ]);
  const [price, qty, percent, rate] = values.map((v) =>
    v.trim() ? Number(v) : NaN,
  );
  const current = scenario(price, qty, rate, terms),
    result = scenario(price, qty, rate, { ...terms, discountPercent: percent });
  return (
    <section className="rounded-2xl bg-[#183f32] p-5 text-white space-y-4">
      <h2 className="text-xl font-bold">Simulador de descuentos</h2>
      <div className="flex flex-wrap gap-2">
        {["Bienvenida", "Por sellos"].map((name, i) => (
          <button
            type="button"
            key={name}
            aria-pressed={index === i}
            className={
              "rounded-xl border px-4 py-2 font-semibold " +
              (index === i
                ? "bg-white text-[#183f32]"
                : "text-white hover:bg-white/10")
            }
            onClick={() => {
              select(i);
              set(
                values.map((v, j) =>
                  j === 2 ? String(plans[i].discountPercent) : v,
                ),
              );
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <p className="text-sm text-emerald-50">
        Actual {terms.discountPercent}% · Mínimo $
        {terms.minimumPurchase.toLocaleString("es-CO")} · Tope $
        {terms.maximumDiscount.toLocaleString("es-CO")} ·{" "}
        {terms.protectTechnicianCommissions
          ? "Comisión sobre el valor original"
          : "Comisión sobre el valor con descuento"}
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {["Ticket en COP", "Redenciones", "Descuento %", "Comisión %"].map(
          (label, i) => (
            <label key={label} className="text-sm">
              {label}
              <input
                type="number"
                min={i === 3 ? 0 : 1}
                max={[2147483647, 100000, 100, 100][i]}
                step={i === 3 ? "any" : 1}
                value={values[i]}
                onChange={(e) =>
                  set(values.map((v, j) => (j === i ? e.target.value : v)))
                }
                className="mt-1 block w-full rounded-lg bg-white p-2 text-base text-neutral-900"
              />
            </label>
          ),
        )}
      </div>
      <div aria-live="polite">
        {result && current ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              "Descuento total",
              "Reducción en comisiones",
              "Costo para TEFF",
              "Costo TEFF actual",
            ].map((label, i) => (
              <div key={label} className="text-sm">
                {label}
                <b className="block text-lg text-[#f4d693] break-words">
                  $
                  {[
                    result.discount,
                    result.commission,
                    result.cost,
                    current.cost,
                  ][i].toLocaleString("es-CO")}
                </b>
              </div>
            ))}
          </div>
        ) : (
          <p>Revisa el mínimo de compra, la cantidad y los porcentajes.</p>
        )}
      </div>
      <p className="text-xs text-emerald-50">
        Estimación para ventas iguales con una sola tasa de comisión. No
        modifica el programa ni la nómina.
      </p>
    </section>
  );
}
