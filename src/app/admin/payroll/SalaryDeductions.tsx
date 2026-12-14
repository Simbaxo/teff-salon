"use client";

import { useState } from "react";
import { employeeContribution } from "@/lib/payroll/fixed-weekly-salary";

const money = (value: number) => "$" + value.toLocaleString("es-CO");

export default function SalaryDeductions({
  week,
  employeeId,
  name,
  gross,
  onSaved,
}: {
  week: string;
  employeeId: number;
  name: string;
  gross: number;
  onSaved: () => void;
}) {
  const [transport, setTransport] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const basicSalary = gross - Number(transport);
  const valid =
    /^\d+$/.test(transport) &&
    basicSalary > 0 &&
    employeeContribution(basicSalary) > 0;
  const amount = valid ? employeeContribution(basicSalary) : 0;

  async function activate() {
    if (
      !valid ||
      saving ||
      !window.confirm(
        `¿Activar salud y pensión para ${name} desde ${week} y las semanas siguientes? Se descontarán ${money(amount)} por cada concepto. Verifica que no estén descontados manualmente.`,
      )
    )
      return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/payroll/salary-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          week,
          employeeId,
          basicSalary,
          transportAllowance: Number(transport),
          confirm: true,
        }),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      onSaved();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Revisa la nómina antes de volver a intentar.",
      );
      setSaving(false);
    }
  }

  return (
    <details className="my-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">
      <summary className="cursor-pointer font-semibold">
        Configurar salud y pensión
      </summary>
      <p className="my-2">
        El auxilio ya está incluido en el salario semanal de {money(gross)}.
        Escribe 0 si no aplica.
      </p>
      <label>
        Auxilio de transporte semanal (COP)
        <input
          inputMode="numeric"
          placeholder="Solo números"
          value={transport}
          disabled={saving}
          onChange={(e) => setTransport(e.target.value)}
          className="mt-1 block w-full rounded-lg border bg-white p-3 text-base"
        />
      </label>
      {valid ? (
        <div className="my-3 space-y-1 tabular-nums">
          <p>Salario básico · {money(basicSalary)}</p>
          <p>Salud (4 %) · −{money(amount)}</p>
          <p>Pensión (4 %) · −{money(amount)}</p>
          <p className="font-bold">
            Neto antes de otros ajustes · {money(gross - 2 * amount)}
          </p>
        </div>
      ) : (
        transport && (
          <p role="alert">
            Revisa el auxilio. Debe ser menor que el salario semanal.
          </p>
        )
      )}
      <p className="my-2">
        Desde {week}, cada semana. Revisa los valores al cierre del mes.
      </p>
      <button
        type="button"
        disabled={!valid || saving}
        onClick={activate}
        className="min-h-11 rounded-xl bg-[#1F5A43] px-4 py-2 font-semibold text-white disabled:opacity-50"
      >
        {saving ? "Activando…" : "Activar descuentos semanales"}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-red-700">
          {error}
        </p>
      )}
    </details>
  );
}
