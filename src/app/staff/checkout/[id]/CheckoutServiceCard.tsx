"use client";

import { useState, type ReactNode } from "react";
import { Pencil, Trash2 } from "lucide-react";
import MoneyInput from "@/components/MoneyInput";
import { getStaffServiceCategory } from "@/lib/services/staff-category-style";

type Technician = {
  id: number;
  name: string;
};

type Props = {
  serviceName: string;
  category?: string;
  price: number;
  employeeId: number;
  employeeName?: string;
  eligibleTechnicians: Technician[];
  attributedCheckoutEnabled: boolean;
  recentlyAdded?: boolean;
  disabled?: boolean;
  children?: ReactNode;

  onPriceChange: (price: number) => void;
  onEmployeeChange: (employeeId: number) => void;
  onRemove: () => void;
};

export default function CheckoutServiceCard({
  serviceName,
  category,
  price,
  employeeId,
  employeeName,
  eligibleTechnicians,
  attributedCheckoutEnabled,
  recentlyAdded = false,
  disabled = false,
  children,
  onPriceChange,
  onEmployeeChange,
  onRemove,
}: Props) {
  const [editingPrice, setEditingPrice] = useState(false);

  const categoryStyle = category
    ? getStaffServiceCategory(category)
    : undefined;

  const selectedIsEligible = eligibleTechnicians.some(
    (technician) => technician.id === employeeId,
  );

  return (
    <article
      className={`min-w-0 rounded-xl border bg-white p-4 transition-colors ${
        recentlyAdded ? "border-[#1F5A43]" : "border-neutral-200"
      }`}
    >
      {/* Service identity and removal control. */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {categoryStyle && (
            <span
              className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${categoryStyle.badgeColor}`}
            >
              {categoryStyle.emoji} {categoryStyle.label}
            </span>
          )}

          <h3 className="mt-2 break-words text-base font-bold text-black">
            {serviceName}
          </h3>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          aria-label={`Quitar ${serviceName}`}
          title="Quitar servicio"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-neutral-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
        >
          <Trash2 size={18} />
        </button>
      </div>

      <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Preserve qualified technician selection. */}
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-medium text-neutral-500">
            Técnica responsable
          </p>

          {attributedCheckoutEnabled ? (
            <select
              value={employeeId}
              disabled={disabled}
              onChange={(event) => onEmployeeChange(Number(event.target.value))}
              aria-label={`Técnica responsable de ${serviceName}`}
              className="min-h-12 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 text-sm text-black disabled:opacity-50"
            >
              {!selectedIsEligible && (
                <option value={employeeId} disabled>
                  Seleccionar técnica habilitada
                </option>
              )}

              {eligibleTechnicians.map((technician) => (
                <option key={technician.id} value={technician.id}>
                  {technician.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="flex min-h-12 items-center rounded-lg bg-neutral-50 px-3 text-sm text-neutral-700">
              {employeeName ?? "Técnica de la cita"}
            </div>
          )}
        </div>

        {/* Show one formatted price until staff needs to edit it. */}
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-medium text-neutral-500">
            Precio del servicio
          </p>

          {editingPrice && !disabled ? (
            <div className="space-y-2">
              <MoneyInput
                value={price}
                onChange={onPriceChange}
                min={0}
                step={1000}
                showCopHint={false}
                aria-label={`Precio de ${serviceName}`}
                className="min-h-12 w-full min-w-0 rounded-lg border border-[#1F5A43] bg-white px-3 text-right text-base font-semibold text-black"
              />

              <button
                type="button"
                onClick={() => setEditingPrice(false)}
                className="min-h-10 w-full rounded-lg bg-[#1F5A43] px-3 text-sm font-semibold text-white"
              >
                Listo
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={() => setEditingPrice(true)}
              aria-label={`Editar precio de ${serviceName}`}
              className="flex min-h-12 w-full items-center justify-between gap-2 rounded-lg border border-neutral-300 bg-white px-3 hover:border-[#1F5A43] disabled:opacity-50"
            >
              <span className="text-base font-semibold text-black">
                ${price.toLocaleString("es-CO")}
              </span>

              <Pencil size={15} className="shrink-0 text-neutral-500" />
            </button>
          )}
        </div>
      </div>

      {/* Contextual controls belonging to this service. */}
      {children}
    </article>
  );
}
