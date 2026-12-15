"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import EmployeeServicesEditor from "../EmployeeServicesEditor";
import { money } from "@/lib/sales/report";
import { employeeContribution } from "@/lib/payroll/fixed-weekly-salary";

const button =
  "min-h-11 rounded-xl bg-[#205943] px-4 text-sm font-bold text-white hover:bg-[#153d2e] disabled:opacity-60";
export function Action({
  id,
  action,
  children,
  label,
  confirm,
  danger = false,
}: {
  id: number;
  action: string;
  children?: ReactNode;
  label: string;
  confirm?: string;
  danger?: boolean;
}) {
  const router = useRouter();
  const [pending, transition] = useTransition();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="space-y-3"
      onChange={() => {
        setError("");
        setSaved(false);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || (confirm && !window.confirm(confirm))) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        data.set("action", action);
        setError("");
        setSaved(false);
        transition(async () => {
          try {
            const response = await fetch(
              "/api/admin/employees/" + id + "/record",
              { method: "POST", body: data },
            );
            const result = await response.json();
            if (!response.ok) throw Error(result.error || "Revisa los datos.");
            if (action === "file" || action === "leave") form.reset();
            setSaved(true);
            router.refresh();
          } catch (err) {
            setError(
              err instanceof Error ? err.message : "No se pudo guardar.",
            );
          }
        });
      }}
    >
      <fieldset disabled={pending} className="min-w-0 space-y-3 empty:hidden">
        {children}
      </fieldset>
      <button
        type="submit"
        disabled={pending}
        className={
          danger
            ? "min-h-11 rounded-xl border border-red-200 px-3 text-sm font-semibold text-red-700 hover:bg-red-50"
            : button
        }
      >
        {pending ? "Guardando…" : label}
      </button>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {saved && !pending && (
        <p role="status" className="font-bold text-[#205943]">
          Cambios guardados
        </p>
      )}
    </form>
  );
}
export function Services({ id }: { id: number }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button className={button} onClick={() => setOpen(true)}>
        Editar servicios
      </button>
      {open && (
        <EmployeeServicesEditor
          employeeId={id}
          onChange={() => router.refresh()}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
export function Salary() {
  const [basic, setBasic] = useState(0),
    [transport, setTransport] = useState(0);
  const deduction = employeeContribution(basic);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Salario básico semanal
          <input
            name="basicSalary"
            type="number"
            min={13}
            required
            onChange={(e) => setBasic(Number(e.target.value))}
          />
        </label>
        <label>
          Auxilio de transporte semanal
          <input
            name="transportAllowance"
            type="number"
            min={0}
            required
            onChange={(e) => setTransport(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="rounded-xl bg-emerald-50 p-3 text-[#205943]">
        Salud {money(deduction)} · Pensión {money(deduction)}
        <strong className="block">
          Neto estimado {money(basic + transport - 2 * deduction)}
        </strong>
      </div>
    </>
  );
}
