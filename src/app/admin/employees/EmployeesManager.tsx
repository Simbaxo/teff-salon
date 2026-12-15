"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import EmployeeServicesEditor from "./EmployeeServicesEditor";

import {
  Search,
  RefreshCw,
  UserPlus,
  ChevronDown,
  CalendarCheck,
  Users,
  UserRoundMinus,
  ClipboardList,
} from "lucide-react";
import { categories, matches, type Member } from "./directory";

type Employee = Member & {
  _count: { appointments: number };
  weeklySalary: number;
  photo?: string;
  rate: number;
  salaryStartDate: string | null;
};

export default function EmployeesManager() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [editingServicesId, setEditingServicesId] = useState<number | null>(
    null,
  );
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCompensationType, setNewCompensationType] = useState<
    "COMMISSION" | "FIXED_WEEKLY"
  >("COMMISSION");
  const [newWeeklySalary, setNewWeeklySalary] = useState("");

  const [filter, setFilter] = useState<Group>("active");
  const [query, setQuery] = useState("");
  const [pay, setPay] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const busy = creating || updatingId !== null || loading;
  function reset() {
    setFilter("active");
    setQuery("");
    setPay("");
    setExpanded(null);
  }
  async function updateEmployeeStatus(
    employee: Employee,
    changes: { active?: boolean; isBookable?: boolean },
  ) {
    if (updatingId !== null) return;

    if (changes.active === false) {
      const confirmed = window.confirm(
        `¿Desactivar a ${employee.name}?\n\n` +
          "No podrá recibir nuevas reservas. " +
          "Sus ventas y registros históricos se conservarán.",
      );

      if (!confirmed) return;
    }

    setMessage("");
    setUpdatingId(employee.id);
    setError("");

    try {
      const response = await fetch(`/api/admin/employees/${employee.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(changes),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error ?? "No se pudo actualizar el empleado.");
      }

      setEmployees((current) =>
        current.map((item) =>
          item.id === employee.id
            ? {
                ...item,
                active: result.active,
                isBookable: result.isBookable,
              }
            : item,
        ),
      );
      setMessage(
        employee.name +
          " · " +
          (changes.active !== undefined
            ? result.active
              ? "Empleado activado"
              : "Empleado desactivado"
            : result.isBookable
              ? "Reservas habilitadas"
              : "Reservas deshabilitadas"),
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Error al actualizar el empleado.",
      );
    } finally {
      setUpdatingId(null);
    }
  }

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/admin/employees", {
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error("No se pudo cargar el personal.");
      }

      const data: Employee[] = await response.json();
      setEmployees(data);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Error al cargar el personal.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEmployees();
  }, [loadEmployees]);

  async function createEmployee(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (creating || updatingId !== null) return;

    const name = newName.trim();

    if (!name) {
      setError("Ingresa el nombre del empleado.");
      return;
    }

    const payload =
      newCompensationType === "COMMISSION"
        ? {
            name,
            compensationType: "COMMISSION",
            isBookable: false,
          }
        : {
            name,
            compensationType: "FIXED_WEEKLY",
            weeklySalary: Number(newWeeklySalary),
            isBookable: false,
          };

    if (
      newCompensationType === "FIXED_WEEKLY" &&
      (!Number.isSafeInteger(Number(newWeeklySalary)) ||
        Number(newWeeklySalary) <= 0)
    ) {
      setError("Ingresa un salario semanal válido.");
      return;
    }

    setMessage("");
    setCreating(true);
    setError("");

    try {
      const response = await fetch("/api/admin/employees", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error ?? "No se pudo crear el empleado.");
      }

      setNewName("");
      setNewCompensationType("COMMISSION");
      setNewWeeklySalary("");
      setShowCreateForm(false);

      reset();
      setExpanded(result.id);
      setMessage(name + " · Empleado creado con reservas deshabilitadas.");
      await loadEmployees();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Error al crear el empleado.",
      );
    } finally {
      setCreating(false);
    }
  }

  const filtered = employees.filter(
    (e) => (!pay || e.compensationType === pay) && matches(e, query),
  );
  const visible = filtered.filter((e) => groups[filter].test(e));
  const selected = employees.find((e) => e.id === editingServicesId);
  return (
    <section className="space-y-4 [&_button]:cursor-pointer [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-50 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-[#205943]">
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-[.18em] text-[#205943]">
            TEFF · Administración
          </p>
          <h1 className="text-3xl font-bold tracking-tight">Personal</h1>
        </div>
        <button
          className={primary}
          disabled={busy}
          aria-expanded={showCreateForm}
          onClick={() => {
            setError("");
            setShowCreateForm(!showCreateForm);
          }}
        >
          {!showCreateForm && <UserPlus size={18} />}
          {showCreateForm ? "Cancelar" : "Agregar empleado"}
        </button>
      </div>
      {showCreateForm && (
        <form
          onSubmit={createEmployee}
          className="rounded-2xl bg-white p-5 shadow-sm space-y-4"
        >
          <div>
            <label
              htmlFor="employee-name"
              className="mb-1 block text-sm font-medium text-neutral-800"
            >
              Nombre
            </label>
            <input
              id="employee-name"
              required
              minLength={2}
              maxLength={100}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-neutral-900"
              placeholder="Nombre del empleado"
            />
          </div>

          <div>
            <label
              htmlFor="employee-compensation"
              className="mb-1 block text-sm font-medium text-neutral-800"
            >
              Tipo de compensación
            </label>
            <select
              id="employee-compensation"
              value={newCompensationType}
              onChange={(event) =>
                setNewCompensationType(
                  event.target.value as "COMMISSION" | "FIXED_WEEKLY",
                )
              }
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-neutral-900"
            >
              <option value="COMMISSION">Comisión (50%)</option>
              <option value="FIXED_WEEKLY">Salario semanal fijo</option>
            </select>
          </div>

          {newCompensationType === "FIXED_WEEKLY" && (
            <div>
              <label
                htmlFor="employee-salary"
                className="mb-1 block text-sm font-medium text-neutral-800"
              >
                Salario semanal (COP)
              </label>
              <input
                id="employee-salary"
                type="number"
                min="1"
                step="1"
                required
                value={newWeeklySalary}
                onChange={(event) => setNewWeeklySalary(event.target.value)}
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-neutral-900"
              />
            </div>
          )}

          <p className="text-sm text-neutral-600">
            El empleado se creará activo, pero con las reservas deshabilitadas
            hasta que se autoricen.
          </p>

          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[#205943] px-5 py-2 text-sm font-semibold text-white hover:bg-green-900 disabled:opacity-50"
          >
            {creating ? "Guardando..." : "Guardar empleado"}
          </button>
        </form>
      )}

      <div
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        aria-label="Filtrar personal"
      >
        {(Object.keys(groups) as Group[]).map((key) => {
          const { title, icon: Icon, test } = groups[key];
          return (
            <button
              key={key}
              aria-pressed={key === filter}
              onClick={() => setFilter(key)}
              className={
                "rounded-2xl p-3 text-left shadow-sm transition sm:p-4 " +
                (key === filter
                  ? "bg-[#205943] text-white shadow-[inset_0_-4px_0_#e5c780]"
                  : "bg-white text-neutral-700 hover:bg-emerald-50")
              }
            >
              <span className="flex items-center justify-between text-2xl font-bold">
                {loading ? "…" : filtered.filter(test).length}
                <Icon
                  size={20}
                  className={
                    key === filter ? "text-[#f4d990]" : "text-[#205943]"
                  }
                />
              </span>
              <span className="text-sm font-semibold">{title}</span>
            </button>
          );
        })}
      </div>
      <div className="rounded-2xl bg-white shadow-sm">
        <div className="flex flex-wrap gap-2 border-b border-neutral-100 p-4">
          <label className="flex min-h-11 min-w-0 basis-full items-center gap-2 rounded-xl border border-neutral-300 px-3 focus-within:ring-2 focus-within:ring-[#205943] sm:flex-1">
            <Search size={18} className="shrink-0 text-neutral-500" />
            <input
              className="w-full min-w-0 outline-none"
              type="search"
              aria-label="Buscar por nombre o servicio"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nombre o servicio"
            />
          </label>
          <select
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-2 text-sm sm:flex-none"
            value={pay}
            aria-label="Tipo de pago"
            onChange={(e) => setPay(e.target.value)}
          >
            <option value="">Todos los pagos</option>
            <option value="COMMISSION">Comisión</option>
            <option value="FIXED_WEEKLY">Salario fijo</option>
          </select>
          <button
            className={secondary}
            disabled={busy}
            onClick={() => {
              setMessage("");
              void loadEmployees();
            }}
            aria-label="Actualizar personal"
          >
            <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
        {error && (
          <p role="alert" className="bg-red-50 p-4 text-sm text-red-800">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="bg-emerald-50 p-4 text-sm text-[#205943]">
            {message}
          </p>
        )}
        {loading ? (
          <p className="p-5">Cargando personal…</p>
        ) : visible.length === 0 ? (
          <div className="p-6 text-center">
            <p className="mb-3 text-neutral-600">
              No hay empleados en esta selección.
            </p>
            <button className={secondary} onClick={reset}>
              Ver activos
            </button>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100">
            {visible.map((e) => {
              const fixed = e.compensationType === "FIXED_WEEKLY",
                open = expanded === e.id;
              const services = e.employeeServices.length;
              const specialties = [
                ...new Set(
                  e.employeeServices.map(
                    ({ service }) =>
                      categories[service.category] ?? service.category,
                  ),
                ),
              ];
              const pending = e._count.appointments;
              return (
                <article key={e.id}>
                  <button
                    className="flex w-full items-center gap-3 p-4 text-left hover:bg-neutral-50 sm:p-5"
                    aria-expanded={open}
                    onClick={() => setExpanded(open ? null : e.id)}
                  >
                    {e.photo ? (
                      <img
                        alt=""
                        className="size-11 shrink-0 rounded-full object-cover"
                        src={
                          "/api/admin/employees/" +
                          e.id +
                          "/record?file=" +
                          e.photo
                        }
                      />
                    ) : (
                      <span className="hidden size-11 shrink-0 items-center justify-center rounded-full bg-[#e5f0e9] font-bold text-[#205943] sm:flex">
                        {e.name
                          .trim()
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((n) => n[0])
                          .join("")
                          .toUpperCase()}
                      </span>
                    )}
                    <span className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <span className="min-w-0">
                        <strong className="block break-words text-base">
                          {e.name}
                        </strong>
                        <span className="block text-sm text-neutral-600">
                          {fixed
                            ? "Salario semanal · $" +
                              e.weeklySalary.toLocaleString("es-CO")
                            : "Comisión · " + e.rate + "%"}
                        </span>
                        {!fixed && (
                          <span
                            className={
                              "block text-xs " +
                              (services ? "text-neutral-600" : "text-amber-800")
                            }
                          >
                            {services
                              ? services +
                                (services === 1 ? " servicio" : " servicios") +
                                " · " +
                                specialties.join(" · ")
                              : "Sin servicios activos"}
                          </span>
                        )}
                      </span>
                      <span
                        className={
                          "w-fit shrink-0 rounded-full px-3 py-1 text-xs font-bold " +
                          (!e.active
                            ? "bg-neutral-100 text-neutral-600"
                            : fixed
                              ? "bg-blue-50 text-blue-800"
                              : e.isBookable
                                ? "bg-emerald-50 text-emerald-800"
                                : "bg-amber-50 text-amber-800")
                        }
                      >
                        {!e.active
                          ? "Inactivo"
                          : fixed
                            ? "Activo · Sin agenda"
                            : e.isBookable
                              ? "Reservas habilitadas"
                              : "Reservas deshabilitadas"}
                      </span>
                    </span>
                    <ChevronDown
                      size={19}
                      className={
                        "shrink-0 text-[#205943] " + (open ? "rotate-180" : "")
                      }
                    />
                  </button>
                  {open && (
                    <div className="space-y-3 bg-neutral-50 p-4 text-sm">
                      {pending > 0 && (
                        <p className="text-amber-900">
                          {pending === 1
                            ? "1 cita sin finalizar"
                            : pending + " citas sin finalizar"}
                          . Resuelve las citas antes de desactivar.
                        </p>
                      )}
                      {fixed ? (
                        <p>
                          El personal con salario fijo no recibe reservas.
                          Consulta las deducciones en Nómina.
                        </p>
                      ) : (
                        e.active &&
                        !services && (
                          <p>
                            Asigna servicios activos para que se puedan reservar
                            con esta persona.
                          </p>
                        )
                      )}
                      <div className="flex flex-wrap gap-2">
                        <Link
                          prefetch={false}
                          className={primary}
                          href={"/admin/employees/" + e.id}
                        >
                          Ver perfil
                        </Link>
                        {!fixed && (
                          <button
                            className={secondary}
                            disabled={busy}
                            onClick={() => setEditingServicesId(e.id)}
                          >
                            Editar servicios
                          </button>
                        )}
                        {!fixed && e.active && (
                          <button
                            className={secondary}
                            disabled={busy}
                            onClick={() =>
                              void updateEmployeeStatus(e, {
                                isBookable: !e.isBookable,
                              })
                            }
                          >
                            {e.isBookable
                              ? "Deshabilitar reservas"
                              : "Habilitar reservas"}
                          </button>
                        )}
                        <button
                          className={e.active ? danger : secondary}
                          disabled={busy || (e.active && pending > 0)}
                          onClick={() =>
                            void updateEmployeeStatus(e, { active: !e.active })
                          }
                        >
                          {updatingId === e.id
                            ? "Guardando…"
                            : e.active
                              ? "Desactivar"
                              : "Activar"}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
      {selected && (
        <EmployeeServicesEditor
          employeeId={selected.id}
          onClose={() => setEditingServicesId(null)}
          onChange={(services) =>
            setEmployees((all) =>
              all.map((e) =>
                e.id === selected.id
                  ? {
                      ...e,
                      employeeServices: services.map((service) => ({
                        service,
                      })),
                    }
                  : e,
              ),
            )
          }
        />
      )}
    </section>
  );
}
const base =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition active:translate-y-px ";
const primary = base + "bg-[#205943] text-white hover:bg-[#16402f]";
const secondary =
  base +
  "border border-neutral-300 bg-white text-[#205943] hover:bg-emerald-50";
const danger =
  base + "border border-red-200 bg-white text-red-700 hover:bg-red-50";
const groups = {
  active: { title: "Activos", icon: Users, test: (e: Member) => e.active },
  enabled: {
    title: "Con reservas habilitadas",
    icon: CalendarCheck,
    test: (e: Member) => e.active && e.isBookable,
  },
  paused: {
    title: "Reservas deshabilitadas",
    icon: ClipboardList,
    test: (e: Member) =>
      e.active && !e.isBookable && e.compensationType === "COMMISSION",
  },
  inactive: {
    title: "Exempleados",
    icon: UserRoundMinus,
    test: (e: Member) => !e.active,
  },
};
type Group = keyof typeof groups;
