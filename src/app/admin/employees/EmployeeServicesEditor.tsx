"use client";

import { useEffect, useState, useRef } from "react";

import { categories as categoryNames, normalize } from "./directory";
type Service = {
  id: number;
  nameEs: string;
  category: string;
  active: boolean;
  assigned: boolean;
};

type EmployeeDetails = {
  id: number;
  name: string;
  active: boolean;
  isBookable: boolean;
  compensationType: "COMMISSION" | "FIXED_WEEKLY";
};

type QualificationsResponse = {
  employee: EmployeeDetails;
  services: Service[];
};

type Props = {
  employeeId: number;
  onClose: () => void;
  onChange: (services: Service[]) => void;
};

export default function EmployeeServicesEditor({
  employeeId,
  onClose,
  onChange,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const [only, setOnly] = useState(false);
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const [data, setData] = useState<QualificationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setData(null);
      setError("");
      setSuccess("");

      try {
        const response = await fetch(
          `/api/admin/employees/${employeeId}/services`,
          { cache: "no-store" },
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.error ?? "No se pudieron cargar los servicios.",
          );
        }

        if (!cancelled) {
          setData(result);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Error al cargar los servicios.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [employeeId]);

  async function toggleService(service: Service) {
    if (!data || savingId !== null) return;

    const removing = service.assigned;

    if (
      !removing &&
      (!service.active ||
        !data.employee.active ||
        data.employee.compensationType !== "COMMISSION")
    ) {
      return;
    }

    setSavingId(service.id);
    setError("");
    setSuccess("");

    const url = `/api/admin/employees/${employeeId}/services`;

    try {
      const response = await fetch(url, {
        method: removing ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serviceId: service.id }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ??
            (removing
              ? "No se pudo quitar el servicio."
              : "No se pudo asignar el servicio."),
        );
      }

      const services = data.services.map((item) =>
        item.id === service.id ? { ...item, assigned: !removing } : item,
      );
      setData({ ...data, services });
      onChange(services.filter((s) => s.active && s.assigned));
      setSuccess(
        removing
          ? `Servicio quitado: ${service.nameEs}`
          : `Servicio asignado: ${service.nameEs}`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo completar la operación.",
      );
    } finally {
      setSavingId(null);
    }
  }

  const visible =
    data?.services.filter(
      (s) =>
        (!only || s.assigned) &&
        normalize(
          s.nameEs + " " + (categoryNames[s.category] ?? s.category),
        ).includes(normalize(search)),
    ) ?? [];
  const categories = data
    ? [...new Set(visible.map((service) => service.category))]
    : [];

  const assignedCount =
    data?.services.filter((service) => service.assigned).length ?? 0;

  const canAssign =
    data?.employee.active === true &&
    data.employee.compensationType === "COMMISSION";

  return (
    <dialog
      ref={modal}
      aria-label="Editar servicios"
      onCancel={(event) => {
        event.preventDefault();
        if (savingId === null) onClose();
      }}
      className="m-auto w-[94vw] max-w-xl rounded-2xl bg-white text-neutral-900 shadow-xl backdrop:bg-black/50"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="border-b border-neutral-200 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="font-semibold text-neutral-900">
                Editar servicios
              </h4>

              <p className="mt-1 text-sm text-neutral-600">
                {data?.employee.name ?? "Cargando empleado..."}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={savingId !== null}
              className="rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
            >
              Cerrar
            </button>
          </div>

          {data && (
            <div className="mt-3 space-y-2">
              <p className="text-xs text-neutral-600">
                Cada cambio se guarda al instante. Las reservas se gestionan por
                separado.
              </p>
              <input
                type="search"
                className="min-h-11 w-full rounded-xl border border-neutral-300 px-3"
                aria-label="Buscar servicio"
                placeholder="Buscar servicio o categoría"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <label className="flex min-h-10 items-center gap-2 text-sm font-semibold text-[#205943]">
                <input
                  className="size-5 accent-[#205943]"
                  type="checkbox"
                  checked={only}
                  onChange={(e) => setOnly(e.target.checked)}
                />
                Solo asignados ({assignedCount})
              </label>
            </div>
          )}
          {loading && (
            <p className="mt-4 text-sm text-neutral-500">
              Cargando servicios...
            </p>
          )}

          {error && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              {error}
            </p>
          )}

          {success && (
            <p role="status" className="mt-4 text-sm text-green-800">
              {success}
            </p>
          )}
        </div>
        {!loading && data && (
          <div className="space-y-4 overflow-y-auto overscroll-contain bg-neutral-50 p-4">
            {!categories.length && (
              <p className="text-sm">No hay servicios para esta selección.</p>
            )}
            {categories.map((category) => (
              <div key={category} className="space-y-2">
                <h5 className="text-sm font-semibold text-neutral-900">
                  {categoryNames[category] ?? category}
                </h5>

                <div className="space-y-2">
                  {visible
                    .filter((service) => service.category === category)
                    .map((service) => {
                      const isSaving = savingId === service.id;

                      const disabled =
                        savingId !== null ||
                        (!service.assigned && (!canAssign || !service.active));

                      return (
                        <label
                          key={service.id}
                          className={
                            "flex cursor-pointer items-center gap-3 rounded-xl border p-3 " +
                            (service.assigned
                              ? "bg-emerald-50 border-emerald-200"
                              : "bg-white border-neutral-200")
                          }
                        >
                          <input
                            type="checkbox"
                            checked={service.assigned}
                            disabled={disabled}
                            onChange={() => {
                              void toggleService(service);
                            }}
                            className="h-5 w-5 accent-green-800 disabled:opacity-60"
                          />

                          <span className="min-w-0 flex-1 text-sm text-neutral-800">
                            {service.nameEs}

                            {!service.active && (
                              <span className="ml-2 text-xs text-neutral-500">
                                (Inactivo)
                              </span>
                            )}

                            {isSaving && (
                              <span className="ml-2 text-xs text-green-700">
                                Guardando...
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>
            ))}

            {!canAssign && (
              <p className="text-xs text-amber-700">
                Este empleado no está habilitado para recibir nuevas
                asignaciones.
              </p>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
