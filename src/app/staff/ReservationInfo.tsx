import Link from "next/link";
import BookingDetailsBadge from "./BookingDetailsBadge";
import BookingDesignPhotoViewer from "./BookingDesignPhotoViewer";
import { Search, X, MessageCircleMore, Award } from "lucide-react";
import { normalizePhoneNumber } from "@/lib/phone";
import { getStaffServiceCategory } from "@/lib/services/staff-category-style";
export function ReservationSearch({
  search,
  setSearch,
}: {
  search: string;
  setSearch: (value: string) => void;
}) {
  return (
    <div className="relative">
      <Search
        size={19}
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400"
      />

      <input
        type="text"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Nombre, teléfono o reserva..."
        aria-label="Buscar reservas"
        className="min-h-12 w-full rounded-xl border border-neutral-200 bg-neutral-50 pl-11 pr-12 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#1F5A43] focus:ring-2 focus:ring-[#1F5A43]/10"
      />

      {search && (
        <button
          type="button"
          onClick={() => setSearch("")}
          aria-label="Limpiar búsqueda"
          className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-neutral-500 hover:text-neutral-900"
        >
          <X size={18} />
        </button>
      )}
    </div>
  );
}
export function ServiceCategoryBadge({ value }: { value: string }) {
  const category = getStaffServiceCategory(value);
  return (
    <>
      {" "}
      {category && (
        <span
          className={`mb-1 inline-flex max-w-full items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${category.badgeColor}`}
        >
          <span aria-hidden="true">{category.emoji}</span>

          {category.label}
        </span>
      )}
    </>
  );
}
function getCustomerBadge(visits: number) {
  if (visits === 0) {
    return {
      label: "Primera visita",
      color: "bg-blue-50 text-blue-700",
    };
  }

  if (visits >= 5) {
    return {
      label: "Cliente frecuente",
      color: "bg-amber-100 text-amber-800",
    };
  }

  return {
    label: "Cliente recurrente",
    color: "bg-emerald-50 text-emerald-800",
  };
}

export function ReservationInfo({
  appointment: first,
  completedVisits,
}: {
  appointment: {
    id: number;
    bookingId: number | null;
    bookingDetailsCount: number;
    isRewardsMember?: boolean;
    hasDesignPhoto?: boolean;
    customer: { id: number; name: string; phone: string | null };
  };
  completedVisits?: number;
}) {
  const customerBadge = getCustomerBadge(completedVisits ?? 0);

  // Prepare the international WhatsApp number.
  const whatsappPhone =
    normalizePhoneNumber(first.customer.phone ?? "")?.replace(/\D/g, "") ??
    null;

  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/staff/customers/${first.customer.id}`}
            className="min-w-0 break-words text-base font-bold text-neutral-900 hover:text-[#1F5A43] hover:underline"
          >
            {first.customer.name}
          </Link>

          {completedVisits !== undefined && (
            <span
              title={`${completedVisits} visitas completadas`}
              className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${customerBadge.color}`}
            >
              {customerBadge.label}
            </span>
          )}

          {first.isRewardsMember && (
            <span
              title="Miembro activo de TEFF Rewards"
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1F5A43] px-2.5 py-1 text-xs font-semibold text-[#E8D39A]"
            >
              <Award className="h-3.5 w-3.5" aria-hidden="true" />
              TEFF Rewards
            </span>
          )}

          <BookingDetailsBadge appointment={first} />
        </div>

        {first.customer.phone && (
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <p className="break-all text-sm text-neutral-500">
              {first.customer.phone}
            </p>

            {whatsappPhone && (
              <a
                href={`https://wa.me/${whatsappPhone}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Abrir WhatsApp de ${first.customer.name}`}
                title="Abrir WhatsApp"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-700 transition-colors hover:bg-green-100 active:bg-green-200"
              >
                <MessageCircleMore size={19} strokeWidth={2} />
              </a>
            )}
          </div>
        )}
        {first.hasDesignPhoto && first.bookingId !== null && (
          <div className="mt-2">
            <BookingDesignPhotoViewer bookingId={first.bookingId} />
          </div>
        )}
      </div>

      {first.bookingId !== null && (
        <span className="shrink-0 rounded-lg bg-neutral-100 px-2.5 py-1 text-xs font-semibold text-neutral-600">
          #{first.bookingId}
        </span>
      )}
    </div>
  );
}
