import Link from "next/link";

export default function BookingDetailsBadge({
  appointment,
}: {
  appointment: {
    id: number;
    bookingId: number | null;
    bookingDetailsCount: number;
    customer: { id: number };
  };
}) {
  const count = appointment.bookingDetailsCount;
  if (!count) return null;

  const anchor =
    appointment.bookingId === null
      ? `appointment-${appointment.id}-details`
      : `booking-${appointment.bookingId}-details`;

  return (
    <Link
      href={`/staff/customers/${appointment.customer.id}#${anchor}`}
      aria-label={
        count === 1
          ? "Ver 1 detalle de la reserva"
          : `Ver ${count} detalles de la reserva`
      }
      className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-full bg-[#E4F0E8] px-2 text-sm font-semibold text-[#1F5A43] hover:bg-[#CCE4D4] focus-visible:ring-2 focus-visible:ring-[#1F5A43]"
    >
      {count}
    </Link>
  );
}
