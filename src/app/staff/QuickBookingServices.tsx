"use client";

import { useEffect, useState } from "react";
import { Trash2, Clock } from "lucide-react";
import StaffServicePicker from "./StaffServicePicker";
import { getStaffServiceCategory } from "@/lib/services/staff-category-style";

export type QuickBookingServiceSelection = {
  serviceId: number;
  employeeId: number | null;
};

type CatalogService = {
  id: number;
  nameEs: string;
  category: string;
  price: number;
  estimatedDuration: number;
  requiresApproval: boolean;
  qualifiedEmployeeIds: number[];
};

type CatalogEmployee = {
  id: number;
  name: string;
};

type Props = {
  value: QuickBookingServiceSelection[];
  onChange: (services: QuickBookingServiceSelection[]) => void;
  disabled?: boolean;
};

function formatMoney(amount: number) {
  return `$${amount.toLocaleString("es-CO")}`;
}

export default function QuickBookingServices({
  value,
  onChange,
  disabled = false,
}: Props) {
  const [services, setServices] = useState<CatalogService[]>([]);
  const [employees, setEmployees] = useState<CatalogEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadCatalog() {
      try {
        const response = await fetch("/api/staff/quick-booking/catalog", {
          cache: "no-store",
          signal: controller.signal,
        });

        const data = (await response.json()) as {
          services?: CatalogService[];
          employees?: CatalogEmployee[];
          error?: string;
        };

        if (!response.ok) {
          throw new Error(data.error ?? "No se pudo cargar el catálogo.");
        }

        if (controller.signal.aborted) return;

        setServices(data.services ?? []);
        setEmployees(data.employees ?? []);
      } catch (cause) {
        if (controller.signal.aborted) return;

        setError(
          cause instanceof Error
            ? cause.message
            : "No se pudo cargar el catálogo.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadCatalog();

    return () => controller.abort();
  }, []);

  // Only offer services with qualified technicians.
  const bookableServices = services.filter(
    (service) => service.qualifiedEmployeeIds.length > 0,
  );

  function addService(service: CatalogService) {
    if (
      disabled ||
      service.qualifiedEmployeeIds.length === 0 ||
      value.some((item) => item.serviceId === service.id)
    ) {
      return;
    }

    onChange([
      ...value,
      {
        serviceId: service.id,
        employeeId: null,
      },
    ]);
  }

  function updateEmployee(serviceId: number, employeeId: number | null) {
    if (disabled) return;

    const service = services.find((item) => item.id === serviceId);

    if (
      !service ||
      (employeeId !== null &&
        !service.qualifiedEmployeeIds.includes(employeeId))
    ) {
      return;
    }

    onChange(
      value.map((item) =>
        item.serviceId === serviceId ? { ...item, employeeId } : item,
      ),
    );
  }

  function removeService(serviceId: number) {
    if (disabled) return;

    onChange(value.filter((item) => item.serviceId !== serviceId));
  }

  const selectedServices = value
    .map((item) => services.find((service) => service.id === item.serviceId))
    .filter((service): service is CatalogService => Boolean(service));

  const totalPrice = selectedServices.reduce(
    (total, service) => total + service.price,
    0,
  );

  const totalDuration = selectedServices.reduce(
    (total, service) => total + service.estimatedDuration,
    0,
  );

  const canAddAnother = bookableServices.some(
    (service) => !value.some((item) => item.serviceId === service.id),
  );

  if (loading) {
    return (
      <p role="status" className="text-sm text-neutral-600">
        Cargando servicios y técnicas...
      </p>
    );
  }

  if (error) {
    return (
      <p role="alert" className="text-sm text-red-700">
        {error}
      </p>
    );
  }

  return (
    <section className="min-w-0 space-y-3">
      {value.length === 0 && (
        <p className="rounded-xl border border-dashed border-neutral-300 p-4 text-center text-sm text-neutral-500">
          Agrega los servicios que desea realizar el cliente.
        </p>
      )}

      {value.map((selection) => {
        const service = services.find(
          (item) => item.id === selection.serviceId,
        );

        if (!service) {
          return (
            <div
              key={selection.serviceId}
              className="rounded-xl border border-amber-200 bg-amber-50 p-4"
            >
              <p className="text-sm text-amber-800">
                Este servicio ya no está disponible.
              </p>

              <button
                type="button"
                disabled={disabled}
                onClick={() => removeService(selection.serviceId)}
                className="mt-2 text-sm font-semibold text-red-700"
              >
                Quitar servicio
              </button>
            </div>
          );
        }

        const category = getStaffServiceCategory(service.category);

        const qualifiedEmployees = employees.filter((employee) =>
          service.qualifiedEmployeeIds.includes(employee.id),
        );

        const hasValidEmployee = qualifiedEmployees.some(
          (employee) => employee.id === selection.employeeId,
        );

        return (
          <article
            key={selection.serviceId}
            className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                {category && (
                  <span
                    className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${category.badgeColor}`}
                  >
                    {category.emoji} {category.label}
                  </span>
                )}

                <h4 className="mt-2 break-words font-bold text-black">
                  {service.nameEs}
                </h4>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-sm font-semibold text-[#1F5A43]">
                    {formatMoney(service.price)}
                  </span>

                  <span className="inline-flex items-center gap-1 text-xs text-neutral-500">
                    <Clock size={14} />
                    {service.estimatedDuration} min
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={disabled}
                onClick={() => removeService(selection.serviceId)}
                aria-label={`Quitar ${service.nameEs}`}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-neutral-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
              >
                <Trash2 size={18} />
              </button>
            </div>

            <div className="mt-4">
              <label
                htmlFor={`quick-employee-${selection.serviceId}`}
                className="block text-xs font-medium text-neutral-500"
              >
                Técnica responsable
              </label>

              <select
                id={`quick-employee-${selection.serviceId}`}
                value={hasValidEmployee ? (selection.employeeId ?? "") : ""}
                disabled={disabled || qualifiedEmployees.length === 0}
                onChange={(event) =>
                  updateEmployee(
                    selection.serviceId,
                    event.target.value ? Number(event.target.value) : null,
                  )
                }
                className="mt-2 min-h-12 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 text-base text-black disabled:opacity-50"
              >
                <option value="">Seleccionar técnica</option>

                {qualifiedEmployees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name}
                  </option>
                ))}
              </select>

              {!hasValidEmployee && qualifiedEmployees.length > 0 && (
                <p className="mt-1 text-xs text-neutral-500">
                  Selecciona una técnica habilitada.
                </p>
              )}

              {qualifiedEmployees.length === 0 && (
                <p className="mt-2 text-xs text-red-700">
                  No hay técnicas habilitadas para este servicio.
                </p>
              )}
            </div>

            {service.requiresApproval && (
              <p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
                Este servicio requiere aprobación.
              </p>
            )}
          </article>
        );
      })}

      <StaffServicePicker
        services={bookableServices}
        selectedServiceIds={value.map((item) => item.serviceId)}
        onSelect={addService}
        disabled={disabled || !canAddAnother}
      />

      {value.length > 0 && (
        <div className="space-y-3 rounded-xl border border-[#D6DDCF] bg-[#F0F4EE] p-4">
          <p className="font-semibold text-black">Resumen de servicios</p>

          <div className="flex justify-between gap-3 text-sm">
            <span className="text-neutral-600">Duración estimada</span>

            <span className="font-semibold text-black">
              {totalDuration} min
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[#D6DDCF] pt-3">
            <span className="font-semibold text-black">Total estimado</span>

            <span className="text-xl font-bold text-[#1F5A43]">
              {formatMoney(totalPrice)}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
