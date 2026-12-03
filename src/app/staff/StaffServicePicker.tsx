"use client";

import { useState } from "react";
import {
  getStaffServiceCategory,
  sortStaffServices,
  STAFF_SERVICE_CATEGORIES,
} from "@/lib/services/staff-category-style";

type CatalogService = {
  id: number;
  nameEs: string;
  category: string;
  price: number;
  estimatedDuration: number;
};

type Props<T extends CatalogService> = {
  services: T[];
  selectedServiceIds: number[];
  onSelect: (service: T) => void;
  disabled?: boolean;
};

function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export default function StaffServicePicker<T extends CatalogService>({
  services,
  selectedServiceIds,
  onSelect,
  disabled = false,
}: Props<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");

  const normalizedSearch = normalizeSearch(search);

  // Filter the catalog without modifying the original service data.
  const filteredServices = sortStaffServices(services).filter(
    (service) =>
      (category === "ALL" || service.category === category) &&
      normalizeSearch(service.nameEs).includes(normalizedSearch),
  );

  function selectService(service: T) {
    if (disabled || selectedServiceIds.includes(service.id)) {
      return;
    }

    onSelect(service);
    setIsOpen(false);
    setSearch("");
  }

  return (
    <section className="space-y-3">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((current) => !current)}
        className="min-h-12 w-full rounded-xl border border-[#1F5A43] bg-white px-4 py-3 text-sm font-semibold text-[#1F5A43] hover:bg-green-50 disabled:opacity-50"
      >
        {isOpen ? "Cerrar catálogo −" : "+ Agregar servicio"}
      </button>

      {isOpen && (
        <div className="space-y-4 rounded-xl border border-neutral-200 bg-white p-4">
          <h3 className="font-semibold text-black">Seleccionar servicio</h3>

          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar servicio..."
            aria-label="Buscar servicio"
            className="min-h-12 w-full rounded-xl border border-neutral-300 px-4 text-sm text-black"
          />

          {/* Reuse the existing staff category styling. */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={category === "ALL"}
              onClick={() => setCategory("ALL")}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                category === "ALL"
                  ? "border-[#1F5A43] bg-[#1F5A43] text-white"
                  : "border-neutral-200 bg-white text-neutral-700"
              }`}
            >
              Todas
            </button>

            {STAFF_SERVICE_CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={category === item.id}
                onClick={() => setCategory(item.id)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                  category === item.id
                    ? "border-[#1F5A43] bg-[#1F5A43] text-white"
                    : `border-transparent ${item.badgeColor}`
                }`}
              >
                {item.emoji} {item.label}
              </button>
            ))}
          </div>

          <div className="max-h-80 space-y-2 overflow-y-auto overscroll-contain">
            {filteredServices.map((service) => {
              const alreadySelected = selectedServiceIds.includes(service.id);

              const serviceCategory = getStaffServiceCategory(service.category);

              return (
                <button
                  key={service.id}
                  type="button"
                  disabled={disabled || alreadySelected}
                  onClick={() => selectService(service)}
                  className="flex min-h-16 w-full items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-3 text-left hover:border-[#1F5A43] hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold text-black">
                      {service.nameEs}
                    </span>

                    <span className="mt-1 block text-xs text-neutral-500">
                      {serviceCategory?.label ?? "Otros"}
                      {" · "}
                      {service.estimatedDuration} min
                    </span>
                  </span>

                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold text-black">
                      ${service.price.toLocaleString("es-CO")}
                    </span>

                    <span className="mt-1 block text-xs font-medium text-[#1F5A43]">
                      {alreadySelected ? "Agregado ✓" : "+ Agregar"}
                    </span>
                  </span>
                </button>
              );
            })}

            {filteredServices.length === 0 && (
              <p className="py-5 text-center text-sm text-neutral-500">
                No se encontraron servicios.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
