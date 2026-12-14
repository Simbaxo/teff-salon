"use client";

import { ReservationInfo, ServiceCategoryBadge } from "./ReservationInfo";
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
  isRewardsMember?: boolean;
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
      category: string;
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
  completedVisits?: number;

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

export function AgendaServiceRow({ item }: { item: Appointment }) {
  return (
    <div className="flex items-start gap-2 py-3 sm:gap-3">
      <div className="w-16 shrink-0 sm:w-20">
        <p className="text-sm font-semibold text-[#1F5A43]">
          {formatTime(item.startTime)}
        </p>

        <p className="mt-1 text-xs text-neutral-500">{item.duration} min</p>
      </div>

      <div className="min-w-0 flex-1">
        {!item.appointmentServices.length && (
          <p className="text-sm font-semibold">Cita</p>
        )}
        {item.appointmentServices.map((entry) => (
          <div key={entry.service.id} className="flex justify-between gap-2">
            <div className="min-w-0 flex-1">
              <ServiceCategoryBadge value={entry.service.category} />
              <p className="break-words text-sm font-semibold text-black">
                {entry.service.nameEs}
              </p>
            </div>

            <span className="whitespace-nowrap text-sm font-semibold text-black">
              ${entry.bookedPrice.toLocaleString("es-CO")}
            </span>
          </div>
        ))}

        {item.appointmentAddons.map((entry) => (
          <div
            key={entry.addon.id}
            className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs text-neutral-500"
          >
            <span className="min-w-0 break-words">+ {entry.addon.nameEs}</span>
            <span>${entry.bookedPrice.toLocaleString("es-CO")}</span>
          </div>
        ))}

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="min-w-0 break-words text-sm text-neutral-600">
            {item.employee?.name ?? "No disponible"}
          </p>
          <span
            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${getStatusClasses(
              item.status,
            )}`}
          >
            {getStatusLabel(item.status)}
          </span>
        </div>
      </div>
    </div>
  );
}

export default function AppointmentCard({
  appointment,
  userRole,
  employees,
  compact = false,
  completedVisits,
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
          : "rounded-xl border-l-4 border-[#1F5A43] bg-white p-4 shadow-sm sm:p-5"
      }
    >
      {!compact && !hasLinkedSale && appointment.status !== "COMPLETED" ? (
        <>
          <ReservationInfo
            appointment={appointment}
            completedVisits={completedVisits}
          />
          {isMultiServiceBooking && bookingAppointmentPosition !== null && (
            <p className="mt-1 text-xs text-neutral-600">
              Servicio {bookingAppointmentPosition} de {bookingAppointmentCount}
            </p>
          )}
          <div className="mt-3 border-y border-neutral-200">
            <AgendaServiceRow item={appointment} />
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 basis-full sm:flex-1">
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
                  <ReservationInfo
                    appointment={appointment}
                    completedVisits={completedVisits}
                  />
                  <div className="mt-3 flex flex-wrap gap-1">
                    {Array.from(
                      new Set(
                        appointment.appointmentServices.map(
                          (item) => item.service.category,
                        ),
                      ),
                    ).map((category) => (
                      <ServiceCategoryBadge key={category} value={category} />
                    ))}
                  </div>
                  <p className="mt-1 text-sm text-neutral-700">
                    <span className="font-semibold text-black">
                      {formatTime(appointment.startTime)}
                    </span>
                    {" · "}
                    {serviceNames}
                  </p>

                  {isMultiServiceBooking &&
                    bookingAppointmentPosition !== null && (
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
        </>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2 empty:hidden">
        {" "}
        <AppointmentStatusActions
          appointment={appointment}
          bookingAppointmentCount={bookingAppointmentCount}
          onUpdateStatus={onUpdateStatus}
        />
        <AppointmentManagementControls
          agendaLabel={compact ? "Gestionar servicio" : "Gestionar reserva"}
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
      </div>{" "}
    </div>
  );
}
