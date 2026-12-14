"use client";

import Link from "next/link";
import BookingDetailsBadge from "./BookingDetailsBadge";
import BookingDesignPhotoViewer from "./BookingDesignPhotoViewer";
import { UserRound } from "lucide-react";
import type { FinalizedAppointmentItem } from "@/lib/appointments/get-finalized-appointment-items";
import {
  formatTime,
  getStatusClasses,
  getStatusLabel,
} from "./staff-formatters";
import AppointmentServicesSummary from "./AppointmentServicesSummary";
import AppointmentManagementControls from "./AppointmentManagementControls";
import AppointmentStatusActions from "./AppointmentStatusActions";

type Appointment = {
  id: number;
  bookingId: number | null;
  bookingDetailsCount: number;
  hasDesignPhoto?: boolean;
  employeeId: number;
  date: string;
  startTime: string;
  duration: number;
  status: string;

  customer: {
    id: number;
    name: string;
    phone: string;
  };

  employee: {
    id: number;
    name: string;
  };

  appointmentServices: {
    bookedPrice: number;
    service: {
      id: number;
      nameEs: string;
    };
  }[];

  appointmentAddons: {
    bookedPrice: number;
    addon: {
      id: number;
      nameEs: string;
    };
  }[];

  saleAppointments: unknown[];
};

type Employee = {
  id: number;
  name: string;
};

type Props = {
  appointment: Appointment;
  userRole: "OWNER" | "RECEPTIONIST" | "TECHNICIAN";
  employees: Employee[];

  compact?: boolean;

  bookingAppointmentCount: number;
  bookingAppointmentPosition: number | null;

  finalizedItems: FinalizedAppointmentItem[];

  reassigningAppointmentId: number | null;
  reschedulingAppointmentId: number | null;

  onReassignEmployee: (appointmentId: number, employeeId: number) => void;

  onRescheduleAppointment: (
    appointmentId: number,
    date: string,
    startTime: string,
  ) => void;

  onUpdateStatus: (appointmentId: number, status: string) => void;

  onDeleteAppointment: (appointmentId: number) => Promise<void>;
};

export default function AppointmentCard({
  appointment,
  userRole,
  employees,
  compact = false,
  bookingAppointmentCount,
  bookingAppointmentPosition,
  finalizedItems,
  reassigningAppointmentId,
  reschedulingAppointmentId,
  onReassignEmployee,
  onRescheduleAppointment,
  onUpdateStatus,
  onDeleteAppointment,
}: Props) {
  const isMultiServiceBooking =
    appointment.bookingId !== null && bookingAppointmentCount > 1;

  const serviceNames =
    appointment.appointmentServices
      .map(({ service }) => service.nameEs)
      .join(", ") || "Cita";

  const hasLinkedSale = appointment.saleAppointments.length > 0;

  // Use the appointment's assigned technician, including inactive employees.
  const assignedTechnicianName = appointment.employee?.name ?? "No disponible";

  return (
    <div
      className={
        compact
          ? "rounded-xl border border-neutral-200 bg-neutral-50 p-4"
          : `rounded-xl p-5 shadow-sm ${
              isMultiServiceBooking
                ? "border-l-4 border-[#1F5A43] bg-white"
                : "bg-white"
            }`
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {compact ? (
            <>
              {/* Customer identity is already shown on the reservation. */}
              <h3 className="break-words text-sm font-bold text-black">
                {serviceNames}
              </h3>

              <p className="mt-1 text-xs text-neutral-500">
                {formatTime(appointment.startTime)}
                {" · "}
                {appointment.duration} min
              </p>
            </>
          ) : (
            <>
              <h3 className="flex flex-wrap items-center gap-2 break-words text-lg font-semibold text-black">
                <Link
                  href={`/staff/customers/${appointment.customer.id}`}
                  className="underline-offset-4 hover:underline"
                >
                  {appointment.customer.name}
                </Link>
                <BookingDetailsBadge appointment={appointment} />
              </h3>

              {appointment.bookingId !== null && (
                <p className="mt-1 text-xs text-neutral-500">
                  Reserva #{appointment.bookingId}
                </p>
              )}

              <p className="mt-1 text-sm text-neutral-700">
                <span className="font-semibold text-black">
                  {formatTime(appointment.startTime)}
                </span>
                {" · "}
                {serviceNames}
              </p>

              <p className="text-sm text-neutral-500">
                {appointment.customer.phone}
              </p>

              {appointment.hasDesignPhoto && appointment.bookingId !== null && (
                <div className="mt-3">
                  <BookingDesignPhotoViewer bookingId={appointment.bookingId} />
                </div>
              )}

              {isMultiServiceBooking && bookingAppointmentPosition !== null && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-green-50 px-3 py-1 text-xs font-bold text-green-900">
                    Servicio {bookingAppointmentPosition} de{" "}
                    {bookingAppointmentCount}
                  </span>
                </div>
              )}
            </>
          )}

          <div className="mt-3 flex w-fit max-w-full items-center gap-2 rounded-lg bg-[#F0F4EE] px-3 py-2 text-[#1F5A43]">
            <UserRound size={16} className="shrink-0" aria-hidden="true" />

            <div className="min-w-0">
              <p className="text-xs font-medium">Técnica asignada</p>

              <p className="break-words text-sm font-semibold">
                {assignedTechnicianName}
              </p>
            </div>
          </div>
        </div>

        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${getStatusClasses(
            appointment.status,
          )}`}
        >
          {getStatusLabel(appointment.status)}
        </span>
      </div>

      {!compact && (
        <div className="mt-4 text-sm text-neutral-700">
          <p>
            <strong>Duración:</strong> {appointment.duration} min
          </p>
        </div>
      )}

      {/* Avoid repeating booked prices inside expanded reservations. */}
      {(!compact || appointment.status === "COMPLETED") && (
        <AppointmentServicesSummary
          status={appointment.status}
          bookedServices={appointment.appointmentServices}
          bookedAddons={appointment.appointmentAddons}
          hasLinkedSale={hasLinkedSale}
          finalizedItems={finalizedItems}
        />
      )}

      <AppointmentManagementControls
        userRole={userRole}
        appointment={appointment}
        employees={employees}
        reassigningAppointmentId={reassigningAppointmentId}
        reschedulingAppointmentId={reschedulingAppointmentId}
        onReassignEmployee={onReassignEmployee}
        onRescheduleAppointment={onRescheduleAppointment}
        onDeleteAppointment={onDeleteAppointment}
        hasLinkedSale={hasLinkedSale}
      />

      <AppointmentStatusActions
        appointment={appointment}
        bookingAppointmentCount={bookingAppointmentCount}
        onUpdateStatus={onUpdateStatus}
      />
    </div>
  );
}
