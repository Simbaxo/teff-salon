"use client";

import Image from "next/image";

import {
  History,
  Gift,
  CheckCircle,
  RefreshCw,
  ChevronDown,
} from "lucide-react";

export type RewardsActivityEvent = {
  id: number;
  type: string;
  title: string;
  date: string;
};

type Props = {
  activity: RewardsActivityEvent[];
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Bogota",
  }).format(new Date(value));
}

export default function CustomerRewardsActivity({ activity }: Props) {
  return (
    <details className="group overflow-hidden rounded-xl border border-[#D6DDCF] bg-white">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <History
          size={22}
          className="shrink-0 text-[#254F3B]"
          aria-hidden="true"
        />

        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-[#254F3B]">
            Actividad de Rewards
          </h3>

          <p className="mt-1 text-xs text-neutral-600">
            Historial de sellos y recompensas
          </p>
        </div>

        <ChevronDown
          size={20}
          className="shrink-0 text-[#254F3B] transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <div className="border-t border-neutral-100 px-4">
        {activity.length === 0 ? (
          <p className="py-5 text-center text-sm text-neutral-600">
            No hay actividad registrada.
          </p>
        ) : (
          <div className="divide-y divide-neutral-100">
            {activity.map((event) => (
              <div key={event.id} className="flex items-center gap-3 py-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E8EDE3] text-[#254F3B]">
                  {event.type.startsWith("STAMP") ? (
                    <Image
                      src="/images/brand/teff-emblem.png"
                      alt=""
                      width={24}
                      height={24}
                      className="h-6 w-6 object-contain"
                    />
                  ) : event.type.startsWith("REWARD") ? (
                    <Gift size={20} aria-hidden="true" />
                  ) : event.type === "MEMBER_ENROLLED" ? (
                    <CheckCircle size={20} aria-hidden="true" />
                  ) : (
                    <RefreshCw size={20} aria-hidden="true" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-neutral-800">
                    {event.title}
                  </p>

                  <p className="mt-1 text-xs text-neutral-600">
                    {formatDate(event.date)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {activity.length > 0 && (
        <p className="border-t border-neutral-100 px-4 py-3 text-xs text-neutral-500">
          Últimos {activity.length} movimientos registrados.
        </p>
      )}
    </details>
  );
}
