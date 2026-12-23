"use client";

import { useState } from "react";
import { getTeffToday } from "@/lib/datetime";
import { getStaffTimeOptions } from "@/lib/appointments/staff-scheduling";
import { formatTime } from "./staff-formatters";

type Props = {
  agendaLabel?: string;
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

  onDeleteAppointment?: (appointmentId: number) => Promise<void>;

  hasLinkedSale: boolean;
};

function ScheduleEditor({
  appointment,
  onRescheduleAppointment,
  disabled,
  canChangeDate,
}: Pick<Props, "appointment" | "onRescheduleAppointment"> & {
  disabled: boolean;
  canChangeDate: boolean;
}) {
  const originalDate = appointment.date.slice(0, 10);
  const originalTime = appointment.startTime.slice(0, 5);

  const [date, setDate] = useState(originalDate);
  const [time, setTime] = useState(originalTime);
  const staffTimeOptions = getStaffTimeOptions(date);

  const hasChanges = date !== originalDate || time !== originalTime;

  const inputClass =
    "mt-2 min-h-12 w-full min-w-0 rounded-xl border border-neutral-300 bg-white px-3 py-3 text-base text-black disabled:opacity-50";

  return (
    <div className="mt-5 space-y-4 border-t border-neutral-200 pt-4">
      <p className="text-sm font-bold text-[#1F5A43]">Reprogramar servicio</p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {canChangeDate && (
          <div className="min-w-0">
            <label
              htmlFor={`date-${appointment.id}`}
              className="block text-sm font-semibold text-black"
            >
              Fecha del servicio
            </label>

            <input
              id={`date-${appointment.id}`}
              type="date"
              min={getTeffToday()}
              value={date}
              disabled={disabled}
              onChange={(event) => setDate(event.target.value)}
              className={inputClass}
            />
          </div>
        )}

        <div className="min-w-0">
          <label
            htmlFor={`time-${appointment.id}`}
            className="block text-sm font-semibold text-black"
          >
            Hora del servicio
          </label>

          <select
            id={`time-${appointment.id}`}
            value={time}
            disabled={disabled}
            onChange={(event) => setTime(event.target.value)}
            className={inputClass}
          >
            {!time && <option value="">Selecciona una hora</option>}

            {Array.from(new Set([...staffTimeOptions, originalTime, time]))
              .filter(Boolean)
              .sort((a, b) => a.localeCompare(b))
              .map((option) => (
                <option key={option} value={option}>
                  {formatTime(option)}
                </option>
              ))}
          </select>
        </div>
      </div>

      <details className="rounded-xl border border-neutral-200 bg-neutral-50 p-3">
        <summary className="cursor-pointer text-sm font-semibold text-[#1F5A43]">
          Hora personalizada
        </summary>

        <div className="mt-3">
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
            value={time}
            disabled={disabled}
            onChange={(event) => setTime(event.target.value)}
            className={inputClass}
          />
        </div>
      </details>

      {hasChanges && (
        <div className="space-y-3">
          <button
            type="button"
            disabled={
              disabled ||
              !date ||
              !time ||
              date < getTeffToday() ||
              (!canChangeDate && date !== originalDate)
            }
            onClick={() => onRescheduleAppointment(appointment.id, date, time)}
            className="min-h-12 w-full rounded-xl bg-[#1F5A43] px-4 py-3 text-sm font-semibold text-white hover:bg-[#174632] disabled:opacity-50"
          >
            {disabled ? "Guardando..." : "Guardar horario"}
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setDate(originalDate);
              setTime(originalTime);
            }}
            className="min-h-11 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm font-semibold text-neutral-700 disabled:opacity-50"
          >
            Descartar cambios
          </button>
        </div>
      )}
    </div>
  );
}

export function ManagementToggle({
  expanded,
  onToggle,
  label = "Gestionar reserva",
}: {
  expanded: boolean;
  onToggle: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="inline-flex min-h-11 items-center justify-center rounded-xl border border-neutral-300 bg-white px-5 py-2.5 text-sm font-semibold text-black hover:bg-neutral-50"
    >
      {expanded ? "Ocultar gestión −" : label + " +"}
    </button>
  );
}

export default function AppointmentManagementControls({
  agendaLabel,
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
  const [expanded, setExpanded] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Preserve existing reassignment and scheduling permissions.
  const canManage =
    userRole === "OWNER" ||
    (userRole === "RECEPTIONIST" &&
      ["REQUESTED", "BOOKED", "CHECKED_IN"].includes(appointment.status));

  // Allow deletion only for unfinished appointments without sales.
  const canDelete =
    Boolean(onDeleteAppointment) &&
    (userRole === "OWNER" || userRole === "RECEPTIONIST") &&
    !hasLinkedSale &&
    ["REQUESTED", "BOOKED", "CHECKED_IN", "IN_PROGRESS"].includes(
      appointment.status,
    );

  if (!canManage && !canDelete) {
    return null;
  }

  const controls = (
    <>
      {" "}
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

          <ScheduleEditor
            key={`${appointment.id}-${appointment.date}-${appointment.startTime}`}
            appointment={appointment}
            onRescheduleAppointment={onRescheduleAppointment}
            disabled={
              reschedulingAppointmentId === appointment.id ||
              reassigningAppointmentId === appointment.id ||
              isDeleting
            }
            canChangeDate={
              !hasLinkedSale &&
              ["REQUESTED", "BOOKED"].includes(appointment.status)
            }
          />
        </>
      )}
      {/* Keep deletion separate from scheduling controls. */}
      {canDelete && onDeleteAppointment && (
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
    </>
  );
  if (agendaLabel)
    return (
      <>
        <ManagementToggle
          expanded={expanded}
          onToggle={() => setExpanded(!expanded)}
          label={agendaLabel}
        />
        <div
          hidden={!expanded}
          className="w-full rounded-xl border border-neutral-200 p-4"
        >
          {controls}
        </div>
      </>
    );
  return (
    <details className="mt-4 rounded-xl border border-neutral-200 px-4 py-3">
      <summary className="cursor-pointer text-sm font-semibold text-black">
        Gestionar
      </summary>

      {controls}
    </details>
  );
}
