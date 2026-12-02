"use client";

import { useState } from "react";
import { getStaffTimeOptions } from "@/lib/appointments/staff-scheduling";
import { formatTime } from "./staff-formatters";

type Props = {
  userRole: "OWNER" | "RECEPTIONIST" | "TECHNICIAN";
  appointment: {
    id: number;
    employeeId: number;
    status: string;
    date: string;
    startTime: string;
  };
  employees: {
    id: number;
    name: string;
  }[];

  reassigningAppointmentId: number | null;
  reschedulingAppointmentId: number | null;

  onReassignEmployee: (appointmentId: number, employeeId: number) => void;

  onRescheduleAppointment: (
    appointmentId: number,
    date: string,
    startTime: string,
  ) => void;

  onDeleteAppointment: (appointmentId: number) => Promise<void>;

  hasLinkedSale: boolean;
};

const staffTimeOptions = getStaffTimeOptions();

export default function AppointmentManagementControls({
  userRole,
  appointment,
  employees,
  reassigningAppointmentId,
  reschedulingAppointmentId,
  onReassignEmployee,
  onRescheduleAppointment,
  onDeleteAppointment,
  hasLinkedSale,
}: Props) {
  const [isDeleting, setIsDeleting] = useState(false);

  // Preserve existing reassignment and scheduling permissions.
  const canManage =
    userRole === "OWNER" ||
    (userRole === "RECEPTIONIST" &&
      ["REQUESTED", "BOOKED", "CHECKED_IN"].includes(appointment.status));

  // Allow deletion only for unfinished appointments without sales.
  const canDelete =
    (userRole === "OWNER" || userRole === "RECEPTIONIST") &&
    !hasLinkedSale &&
    ["REQUESTED", "BOOKED", "CHECKED_IN", "IN_PROGRESS"].includes(
      appointment.status,
    );

  if (!canManage && !canDelete) {
    return null;
  }

  return (
    <details className="mt-4 rounded-xl border border-neutral-200 px-4 py-3">
      <summary className="cursor-pointer text-sm font-semibold text-black">
        Gestionar
      </summary>

      {canManage && (
        <>
          <label
            htmlFor={`employee-${appointment.id}`}
            className="block text-sm font-semibold text-black"
          >
            Técnica
          </label>

          <select
            id={`employee-${appointment.id}`}
            value={appointment.employeeId}
            disabled={reassigningAppointmentId === appointment.id}
            onChange={(event) => {
              const newEmployeeId = Number(event.target.value);

              if (newEmployeeId !== appointment.employeeId) {
                onReassignEmployee(appointment.id, newEmployeeId);
              }
            }}
            className="mt-2 rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm text-black"
          >
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
              </option>
            ))}
          </select>

          {reassigningAppointmentId === appointment.id && (
            <p className="mt-2 text-sm text-neutral-500">
              Cambiando Técnica...
            </p>
          )}

          <div className="mt-4">
            <label
              htmlFor={`time-${appointment.id}`}
              className="block text-sm font-semibold text-black"
            >
              Hora del servicio
            </label>

            <select
              id={`time-${appointment.id}`}
              value={appointment.startTime}
              disabled={reschedulingAppointmentId === appointment.id}
              onChange={(event) => {
                const newStartTime = event.target.value;

                if (newStartTime !== appointment.startTime) {
                  onRescheduleAppointment(
                    appointment.id,
                    appointment.date.slice(0, 10),
                    newStartTime,
                  );
                }
              }}
              className="mt-2 min-h-11 w-full max-w-sm rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm text-black"
            >
              {Array.from(new Set([...staffTimeOptions, appointment.startTime]))
                .sort((a, b) => a.localeCompare(b))
                .map((time) => (
                  <option key={time} value={time}>
                    {formatTime(time)}
                  </option>
                ))}
            </select>

            <details className="mt-3 max-w-sm rounded-xl border border-neutral-200 bg-neutral-50 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-[#1F5A43]">
                Hora personalizada
              </summary>

              <div className="mt-3 space-y-3">
                <p className="text-xs text-neutral-600">
                  Selecciona una hora exacta, incluso fuera del horario
                  habitual.
                </p>

                <label
                  htmlFor={`custom-time-${appointment.id}`}
                  className="block text-sm font-medium text-black"
                >
                  Hora exacta
                </label>

                <input
                  id={`custom-time-${appointment.id}`}
                  type="time"
                  step={60}
                  defaultValue={appointment.startTime.slice(0, 5)}
                  disabled={reschedulingAppointmentId === appointment.id}
                  className="min-h-12 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base text-black"
                />

                <button
                  type="button"
                  disabled={reschedulingAppointmentId === appointment.id}
                  onClick={() => {
                    const input = document.getElementById(
                      `custom-time-${appointment.id}`,
                    ) as HTMLInputElement | null;

                    if (!input?.value) {
                      window.alert("Selecciona una hora válida.");
                      return;
                    }

                    if (input.value === appointment.startTime.slice(0, 5)) {
                      return;
                    }

                    void onRescheduleAppointment(
                      appointment.id,
                      appointment.date.slice(0, 10),
                      input.value,
                    );
                  }}
                  className="min-h-12 w-full rounded-xl bg-[#1F5A43] px-4 py-3 text-sm font-semibold text-white hover:bg-[#174632] disabled:opacity-50"
                >
                  Guardar hora personalizada
                </button>
              </div>
            </details>

            {reschedulingAppointmentId === appointment.id && (
              <p className="mt-2 text-sm text-neutral-500">
                Cambiando horario...
              </p>
            )}
          </div>
        </>
      )}

      {/* Keep deletion separate from scheduling controls. */}
      {canDelete && (
        <div className="mt-5 border-t border-neutral-200 pt-4">
          <button
            type="button"
            disabled={isDeleting}
            onClick={async () => {
              const confirmed = window.confirm(
                "¿Seguro que deseas eliminar esta cita permanentemente? Esta acción no se puede deshacer. Si el cliente canceló su cita, utiliza la opción Cancelar Cita.",
              );

              if (!confirmed) return;

              setIsDeleting(true);

              try {
                await onDeleteAppointment(appointment.id);
              } finally {
                setIsDeleting(false);
              }
            }}
            className="min-h-11 w-full rounded-xl border border-red-200 bg-white px-4 py-3 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            {isDeleting ? "Eliminando cita..." : "Eliminar Cita"}
          </button>

          <p className="mt-2 text-xs text-neutral-500">
            Utiliza esta opción únicamente para citas registradas por error.
          </p>
        </div>
      )}
    </details>
  );
}
