"use client";

import { useState } from "react";

export function useAppointmentScheduling(
  loadAppointments: () => Promise<void>,
) {
  const [reassigningAppointmentId, setReassigningAppointmentId] = useState<
    number | null
  >(null);

  const [reschedulingAppointmentId, setReschedulingAppointmentId] = useState<
    number | null
  >(null);

  // Reassign an appointment to another qualified technician.
  // Appointment overlaps can be intentionally overridden after confirmation.
  async function reassignEmployee(appointmentId: number, employeeId: number) {
    try {
      setReassigningAppointmentId(appointmentId);

      async function sendReassignmentRequest(overrideOverlap = false) {
        const response = await fetch(
          `/api/appointments/${appointmentId}/employee`,
          {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              employeeId,
              overrideOverlap,
            }),
          },
        );

        const data = await response.json();

        return {
          response,
          data,
        };
      }

      // First attempt keeps normal overlap protection enabled.
      let { response, data } = await sendReassignmentRequest();

      // If the new technician already has another appointment,
      // staff may intentionally override the overlap.
      if (response.status === 409 && data.conflictType === "APPOINTMENT") {
        const confirmed = window.confirm(
          "Esta técnica ya tiene otra cita durante este horario.\n\n¿Deseas asignar la cita de todas formas?",
        );

        if (!confirmed) {
          return;
        }

        // Retry only after explicit confirmation.
        ({ response, data } = await sendReassignmentRequest(true));
      }

      if (!response.ok) {
        if (response.status === 409 && data.conflictType === "SCHEDULE_BLOCK") {
          alert("La técnica tiene un bloqueo de horario durante este período.");
          return;
        }

        alert(data.error || "No se pudo cambiar la técnica");
        return;
      }

      // Reload so the appointment moves to the correct technician.
      await loadAppointments();
    } catch (error) {
      console.error(error);
      alert("No se pudo cambiar la técnica");
    } finally {
      setReassigningAppointmentId(null);
    }
  }

  // Change the schedule of one appointment block without changing
  // the other services that belong to the same customer booking
  // Appointment overlaps can be intentionally overridden after confirmation
  async function rescheduleAppointment(
    appointmentId: number,
    date: string,
    startTime: string,
  ) {
    try {
      setReschedulingAppointmentId(appointmentId);

      async function sendRescheduleRequest(
        overrideOverlap = false,
        overrideOutsideHours = false,
      ) {
        const response = await fetch(
          `/api/appointments/${appointmentId}/schedule`,
          {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              date,
              startTime,
              overrideOverlap,
              overrideOutsideHours,
            }),
          },
        );

        const data = await response.json();

        return {
          response,
          data,
        };
      }

      // First attempt respects all normal scheduling restrictions.
      let overrideOverlap = false;
      let overrideOutsideHours = false;

      let { response, data } = await sendRescheduleRequest();

      for (let attempt = 0; attempt < 3; attempt++) {
        if (response.status !== 409) break;

        if (data.conflictType === "OUTSIDE_HOURS" && !overrideOutsideHours) {
          const confirmed = window.confirm(
            "La hora seleccionada está fuera del horario habitual del salón.\n\n¿Deseas guardar la cita de todas formas?",
          );

          if (!confirmed) return;

          overrideOutsideHours = true;
        } else if (data.conflictType === "APPOINTMENT" && !overrideOverlap) {
          const confirmed = window.confirm(
            "Este horario se superpone con otra cita.\n\n¿Deseas guardar la cita de todas formas?",
          );

          if (!confirmed) return;

          overrideOverlap = true;
        } else {
          break;
        }

        ({ response, data } = await sendRescheduleRequest(
          overrideOverlap,
          overrideOutsideHours,
        ));
      }

      if (!response.ok) {
        if (response.status === 409 && data.conflictType === "SCHEDULE_BLOCK") {
          alert("La técnica tiene un bloqueo de horario durante este período.");
          return;
        }

        alert(data.error || "No se pudo cambiar el horario");
        return;
      }

      // Reload so technician columns and appointment times stay synchronized.
      await loadAppointments();
    } catch (error) {
      console.error(error);
      alert("No se pudo cambiar el horario");
    } finally {
      setReschedulingAppointmentId(null);
    }
  }

  return {
    reassigningAppointmentId,
    reschedulingAppointmentId,
    reassignEmployee,
    rescheduleAppointment,
  };
}
