"use client";

import { useState } from "react";
import { Pencil, Plus, X } from "lucide-react";
import MoneyInput from "@/components/MoneyInput";

type SelectedAddon = {
  instanceId: string;
  bookedPrice: number;
  addon: {
    id: number;
    nameEs: string;
  };
};

type AvailableAddon = {
  id: number;
  nameEs: string;
  price: number;
  estimatedDuration: number;
};

type Props = {
  serviceName: string;
  servicePrice: number;
  addons: SelectedAddon[];
  availableAddons: AvailableAddon[];

  disabled?: boolean;
  canAdd?: boolean;

  onAdd: (addon: AvailableAddon) => void;
  onRemove: (instanceId: string) => void;
  onPriceChange: (instanceId: string, price: number) => void;
};

export default function CheckoutAddonControls({
  serviceName,
  servicePrice,
  addons,
  availableAddons,
  disabled = false,
  canAdd = true,
  onAdd,
  onRemove,
  onPriceChange,
}: Props) {
  const [isOpen, setIsOpen] = useState(false);

  const [editingInstanceId, setEditingInstanceId] = useState<string | null>(
    null,
  );

  const addonsTotal = addons.reduce(
    (total, item) => total + item.bookedPrice,
    0,
  );

  const serviceSubtotal = servicePrice + addonsTotal;

  const orderedAddons = [...availableAddons].sort((a, b) =>
    a.nameEs.localeCompare(b.nameEs, "es"),
  );

  return (
    <section className="mt-4 space-y-3 border-t border-neutral-200 pt-4">
      {addons.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-neutral-500">Adicionales</p>

          {addons.map((item) => (
            <div key={item.instanceId} className="rounded-lg bg-neutral-50 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 break-words text-sm font-medium text-black">
                  + {item.addon.nameEs}
                </span>

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    setEditingInstanceId((current) =>
                      current === item.instanceId ? null : item.instanceId,
                    )
                  }
                  aria-label={`Editar precio de ${item.addon.nameEs}`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-black hover:bg-white disabled:opacity-50"
                >
                  ${item.bookedPrice.toLocaleString("es-CO")}
                  <Pencil size={14} className="text-neutral-500" />
                </button>

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onRemove(item.instanceId);

                    if (editingInstanceId === item.instanceId) {
                      setEditingInstanceId(null);
                    }
                  }}
                  aria-label={`Quitar ${item.addon.nameEs} de ${serviceName}`}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-neutral-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                >
                  <X size={18} />
                </button>
              </div>

              {editingInstanceId === item.instanceId && !disabled && (
                <div className="mt-2 flex items-center gap-2">
                  <MoneyInput
                    value={item.bookedPrice}
                    onChange={(price) => {
                      if (Number.isSafeInteger(price) && price >= 0) {
                        onPriceChange(item.instanceId, price);
                      }
                    }}
                    min={0}
                    step={1000}
                    showCopHint={false}
                    aria-label={`Precio de ${item.addon.nameEs}`}
                    className="min-h-11 w-full min-w-0 rounded-lg border border-[#1F5A43] bg-white px-3 text-right text-sm font-semibold text-black"
                  />

                  <button
                    type="button"
                    onClick={() => setEditingInstanceId(null)}
                    className="min-h-11 rounded-lg bg-[#1F5A43] px-4 text-sm font-semibold text-white"
                  >
                    Listo
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Only display add-ons compatible with this service. */}
      {canAdd && orderedAddons.length > 0 && (
        <>
          <button
            type="button"
            disabled={disabled}
            aria-expanded={isOpen}
            onClick={() => setIsOpen((current) => !current)}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#1F5A43] bg-white px-3 text-sm font-semibold text-[#1F5A43] hover:bg-green-50 disabled:opacity-50"
          >
            {isOpen ? (
              "Cerrar adicionales −"
            ) : (
              <>
                <Plus size={16} />
                Agregar adicional
              </>
            )}
          </button>

          {isOpen && (
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-neutral-200 p-2">
              {orderedAddons.map((addon) => (
                <button
                  key={addon.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    onAdd(addon);
                    setIsOpen(false);
                  }}
                  className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white p-3 text-left hover:border-[#1F5A43] hover:bg-green-50 disabled:opacity-50"
                >
                  <span className="min-w-0 flex-1 break-words text-sm font-medium text-black">
                    {addon.nameEs}
                  </span>

                  <span className="shrink-0 text-sm font-semibold text-black">
                    ${addon.price.toLocaleString("es-CO")}
                  </span>

                  <Plus size={16} className="shrink-0 text-[#1F5A43]" />
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {addons.length > 0 && (
        <div className="flex items-center justify-between gap-3 border-t border-neutral-200 pt-3">
          <span className="text-sm text-neutral-500">
            Subtotal del servicio
          </span>

          <span className="font-bold text-[#1F5A43]">
            ${serviceSubtotal.toLocaleString("es-CO")}
          </span>
        </div>
      )}
    </section>
  );
}
