"use client";

import Link from "next/link";
import { canMarkNoShow } from "./staff-formatters";

type Props = {
  appointment: {
    id: number;
    bookingId: number | null;
    status: string;
    date: string;
    startTime: string;
  };
  bookingAppointmentCount: number;
  onUpdateStatus: (appointmentId: number, status: string) => void;
};

export default function AppointmentStatusActions({
  appointment,
  bookingAppointmentCount,
  onUpdateStatus,
}: Props) {
  const isMultiServiceBooking =
    appointment.bookingId !== null && bookingAppointmentCount > 1;

  return (
    <>
      {appointment.status === "REQUESTED" && (
        <button
          type="button"
          onClick={() => onUpdateStatus(appointment.id, "BOOKED")}
          className="rounded-xl bg-[#1F5A43] hover:bg-[#174632] min-h-11 px-4 py-2.5 text-sm font-semibold text-white"
        >
          Confirmar Cita
        </button>
      )}

      {appointment.status === "BOOKED" && (
        <>
          {(appointment.bookingId === null ||
            bookingAppointmentCount === 1) && (
            <button
              type="button"
              onClick={() => onUpdateStatus(appointment.id, "CHECKED_IN")}
              className="rounded-xl bg-blue-600 min-h-11 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Cliente Llegó
            </button>
          )}

          {canMarkNoShow(appointment.date, appointment.startTime) && (
            <button
              type="button"
              onClick={() => {
                const confirmed = window.confirm(
                  "¿Marcar esta cita como No Asistió?",
                );

                if (confirmed) {
                  onUpdateStatus(appointment.id, "NO_SHOW");
                }
              }}
              className="rounded-xl border border-neutral-300 bg-white min-h-11 px-4 py-2.5 text-sm font-semibold text-black"
            >
              No Asistió
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const confirmed = window.confirm(
                "¿Seguro que deseas cancelar esta cita?",
              );

              if (confirmed) {
                onUpdateStatus(appointment.id, "CANCELLED");
              }
            }}
            className="rounded-xl border border-red-200 bg-white min-h-11 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50"
          >
            {isMultiServiceBooking ? "Cancelar Servicio" : "Cancelar Cita"}
          </button>
        </>
      )}

      {(appointment.status === "CHECKED_IN" ||
        appointment.status === "IN_PROGRESS") && (
        <>
          {!isMultiServiceBooking && (
            <>
              <Link
                href={`/staff/checkout/${appointment.id}`}
                className="inline-flex items-center rounded-xl bg-[#1F5A43] min-h-11 px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#174632]"
              >
                Finalizar Servicio
              </Link>

              <button
                type="button"
                onClick={() => {
                  const confirmed = window.confirm(
                    "¿Deseas deshacer la llegada del cliente y volver a reservar la cita?",
                  );

                  if (confirmed) {
                    onUpdateStatus(appointment.id, "BOOKED");
                  }
                }}
                className="rounded-xl border border-neutral-300 bg-white min-h-11 px-4 py-2.5 text-sm font-semibold text-black"
              >
                Deshacer Llegada
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              const confirmed = window.confirm(
                "¿Seguro que deseas cancelar esta cita?",
              );

              if (confirmed) {
                onUpdateStatus(appointment.id, "CANCELLED");
              }
            }}
            className="rounded-xl border border-red-200 bg-white min-h-11 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50"
          >
            {isMultiServiceBooking ? "Cancelar Servicio" : "Cancelar Cita"}
          </button>
        </>
      )}
    </>
  );
}
