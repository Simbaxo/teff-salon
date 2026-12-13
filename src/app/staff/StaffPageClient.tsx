"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import BookingDetailsBadge from "./BookingDetailsBadge";
import BookingDesignPhotoViewer from "./BookingDesignPhotoViewer";
import { getTeffToday, addTeffDays } from "@/lib/datetime";
import type { QuickBookingCustomer } from "./QuickBookingCustomerPicker";
import type { QuickBookingServiceSelection } from "./QuickBookingServices";
import StaffBookingConfirmation, {
  type StaffBookingConfirmationDetails,
} from "./StaffBookingConfirmation";
import {
  getStatusLabel,
  formatTime,
  getStatusClasses,
} from "./staff-formatters";
import { CalendarOff, CalendarDays, History, UsersRound } from "lucide-react";
import { getUniqueFinalizedSales } from "@/lib/appointments/get-unique-finalized-sales";
import { classifyFinalizedSaleItems } from "@/lib/appointments/classify-finalized-sale-items";
import InternalHeader from "@/components/InternalHeader";
import ScheduleManager from "./ScheduleManager";
import QuickBookingModal from "./QuickBookingModal";
import FinalizedSalesSection from "./FinalizedSalesSection";
import AppointmentCard from "./AppointmentCard";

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
  notes: string | null;

  customer: {
    id: number;
    name: string;
    phone: string;
    email: string | null;
  };

  employee: {
    id: number;
    name: string;
  };

  appointmentServices: {
    bookedPrice: number;
    bookedDuration: number;
    service: {
      id: number;
      nameEs: string;
      nameEn: string;
    };
  }[];

  appointmentAddons: {
    bookedPrice: number;
    bookedDuration: number;
    addon: {
      id: number;
      nameEs: string;
      nameEn: string;
    };
  }[];
  // Finalized checkout data, available only from the staff API.
  saleAppointments: {
    sale: {
      id: number;
      finalTotal: number;

      lineItems: {
        id: number;
        itemType: string;
        itemName: string;
        unitPrice: number;
        employeeId: number | null;
        appointmentId: number | null;
        parentLineItemId: number | null;
      }[];

      saleAppointments: {
        appointment: {
          id: number;
          customerId: number;
        };
      }[];
    };
  }[];
};

type Employee = {
  id: number;
  name: string;
  active: boolean;
};

type StaffPageClientProps = {
  userName: string;
  userRole: "OWNER" | "RECEPTIONIST" | "TECHNICIAN";
  initialBookingCustomer?: QuickBookingCustomer | null;
};

export default function StaffPage({
  userName,
  userRole,
  initialBookingCustomer = null,
}: StaffPageClientProps) {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  // Active technicians available for appointment reassignment
  const [employees, setEmployees] = useState<Employee[]>([]);
  // Track which appointment is currently being reassigned
  const [reassigningAppointmentId, setReassigningAppointmentId] = useState<
    number | null
  >(null);
  // Track which individual service block is being rescheduled.
  const [reschedulingAppointmentId, setReschedulingAppointmentId] = useState<
    number | null
  >(null);
  // Track whether the staff appointment data is still loading.
  const [isLoading, setIsLoading] = useState(true);
  // Show a useful message if appointment data cannot be loaded.
  const [loadError, setLoadError] = useState(false);
  // Track expanded reservations independently for each technician.
  const [expandedBookingGroups, setExpandedBookingGroups] = useState<string[]>(
    [],
  );
  // Default the staff calendar to today's date in Medellin.
  const [selectedDate, setSelectedDate] = useState(getTeffToday());

  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");

  const [showQuickBooking, setShowQuickBooking] = useState(
    Boolean(initialBookingCustomer),
  );

  // Saved reservation to display in the customer-facing confirmation.
  const [confirmedStaffBooking, setConfirmedStaffBooking] =
    useState<StaffBookingConfirmationDetails | null>(null);

  const [showScheduleManager, setShowScheduleManager] = useState(false);

  const [checkingInBookingId, setCheckingInBookingId] = useState<number | null>(
    null,
  );

  const [quickBookingCustomer, setQuickBookingCustomer] =
    useState<QuickBookingCustomer | null>(initialBookingCustomer);

  const [quickBookingServices, setQuickBookingServices] = useState<
    QuickBookingServiceSelection[]
  >([]);

  const [quickBookingDate, setQuickBookingDate] = useState(selectedDate);
  const [quickBookingTime, setQuickBookingTime] = useState("10:00");
  const [quickBookingCustomTime, setQuickBookingCustomTime] = useState(false);

  const [quickBookingSaving, setQuickBookingSaving] = useState(false);
  const [quickBookingError, setQuickBookingError] = useState("");
  const [quickBookingWhatsappConsent, setQuickBookingWhatsappConsent] =
    useState(false);

  const quickBookingSavingRef = useRef(false);

  const quickBookingSubmissionRef = useRef<{
    signature: string;
    requestKey: string;
  } | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);

    // Open quick booking when arriving from Próximas citas.
    const openNewBooking = url.searchParams.get("newBooking") === "true";

    if (
      openNewBooking &&
      (userRole === "OWNER" || userRole === "RECEPTIONIST")
    ) {
      setShowQuickBooking(true);
    }

    // Remove booking parameters so refreshing does not reopen the modal.
    if (url.searchParams.has("bookCustomerId") || openNewBooking) {
      url.searchParams.delete("bookCustomerId");
      url.searchParams.delete("newBooking");

      window.history.replaceState(
        window.history.state,
        "",
        url.pathname + url.search + url.hash,
      );
    }
  }, [userRole]);

  async function confirmQuickBooking() {
    if (quickBookingSavingRef.current) return;

    setQuickBookingError("");

    if (!quickBookingCustomer) {
      setQuickBookingError("Selecciona o registra un cliente.");
      return;
    }

    if (
      quickBookingCustomer.kind === "new" &&
      (!quickBookingCustomer.name.trim() || !quickBookingCustomer.phone.trim())
    ) {
      setQuickBookingError(
        "Ingresa el nombre del cliente y un número de celular válido.",
      );
      return;
    }

    if (quickBookingServices.length === 0) {
      setQuickBookingError("Selecciona al menos un servicio.");
      return;
    }

    if (quickBookingServices.some((service) => service.employeeId == null)) {
      setQuickBookingError("Selecciona una técnica para cada servicio.");
      return;
    }

    if (!quickBookingDate || !quickBookingTime) {
      setQuickBookingError("Selecciona la fecha y hora de la cita.");
      return;
    }

    const customer =
      quickBookingCustomer.kind === "existing"
        ? {
            kind: "existing" as const,
            id: quickBookingCustomer.id,
          }
        : {
            kind: "new" as const,
            name: quickBookingCustomer.name,
            phone: quickBookingCustomer.phone,
            email: quickBookingCustomer.email,
          };

    const services = quickBookingServices.map((service) => ({
      serviceId: service.serviceId,
      employeeId: service.employeeId!,
    }));

    const details = {
      customer,
      services,
      date: quickBookingDate,
      startTime: quickBookingTime,
      whatsappConsent: quickBookingWhatsappConsent,
    };

    const signature = JSON.stringify(details);

    if (
      !quickBookingSubmissionRef.current ||
      quickBookingSubmissionRef.current.signature !== signature
    ) {
      quickBookingSubmissionRef.current = {
        signature,
        requestKey: crypto.randomUUID(),
      };
    }

    const requestKey = quickBookingSubmissionRef.current.requestKey;

    quickBookingSavingRef.current = true;
    setQuickBookingSaving(true);

    let overrideOverlap = false;
    let overrideOutsideHours = false;

    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const response = await fetch("/api/staff/quick-booking/create", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            requestKey,
            ...details,
            overrideOverlap,
            overrideOutsideHours,
          }),
        });

        const result = await response.json();

        if (response.ok) {
          const savedBookingId = Number(result.bookingId);

          // The reservation has already been saved successfully.
          // Close the booking form and refresh the agenda.
          setShowQuickBooking(false);
          setQuickBookingCustomer(null);
          setQuickBookingServices([]);
          setQuickBookingError("");
          quickBookingSubmissionRef.current = null;

          setSelectedDate(quickBookingDate);

          // Confirmation errors must never be reported as booking failures.
          try {
            const confirmation =
              await getStaffBookingConfirmation(savedBookingId);

            setConfirmedStaffBooking(confirmation);
          } catch (error) {
            console.error("Booking confirmation details failed:", error);

            window.alert(
              `La reserva #${savedBookingId} se guardó correctamente, ` +
                "pero no se pudo mostrar la tarjeta de confirmación. " +
                "Puedes encontrarla en la agenda.",
            );
          }

          await loadAppointments();
          return;
        }

        if (
          response.status === 409 &&
          result.conflictType === "OUTSIDE_HOURS" &&
          !overrideOutsideHours
        ) {
          const confirmed = window.confirm(
            "Esta cita está fuera del horario habitual del salón. ¿Deseas crearla de todas formas?",
          );

          if (!confirmed) return;

          overrideOutsideHours = true;
          continue;
        }

        if (
          response.status === 409 &&
          result.conflictType === "APPOINTMENT" &&
          !overrideOverlap
        ) {
          const confirmed = window.confirm(
            "La técnica ya tiene otra cita en ese horario. ¿Deseas crear esta reserva aunque se superpongan?",
          );

          if (!confirmed) return;

          overrideOverlap = true;
          continue;
        }

        setQuickBookingError(
          typeof result.error === "string"
            ? result.error
            : "No se pudo guardar la reserva.",
        );

        return;
      }

      setQuickBookingError(
        "No se pudo completar la confirmación. Intenta nuevamente.",
      );
    } catch (error) {
      console.error("Quick Booking failed:", error);

      setQuickBookingError(
        "Error de conexión. Puedes intentar guardar nuevamente sin duplicar la reserva.",
      );
    } finally {
      quickBookingSavingRef.current = false;
      setQuickBookingSaving(false);
    }
  }

  async function getStaffBookingConfirmation(
    bookingId: number,
  ): Promise<StaffBookingConfirmationDetails> {
    const response = await fetch("/api/appointments", {
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error("No se pudieron consultar los detalles de la reserva.");
    }

    const appointments = (await response.json()) as Appointment[];

    const bookingAppointments = appointments
      .filter((appointment) => appointment.bookingId === bookingId)
      .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id - b.id);

    if (bookingAppointments.length === 0) {
      throw new Error("No se encontraron las citas de esta reserva.");
    }

    const first = bookingAppointments[0];

    const services = bookingAppointments.flatMap((appointment) =>
      appointment.appointmentServices.map((item) => ({
        id: appointment.id * 100000 + item.service.id,
        name: item.service.nameEs,
        technician: appointment.employee.name,
        startTime: appointment.startTime,
      })),
    );

    if (services.length === 0) {
      throw new Error("La reserva no contiene servicios.");
    }

    return {
      bookingId,
      customerName: first.customer.name,
      date: first.date.slice(0, 10),
      services,
    };
  }

  // Load The Appointments from the Staff API
  async function loadAppointments() {
    try {
      setIsLoading(true);
      setLoadError(false);

      const response = await fetch("/api/appointments");

      if (!response.ok) {
        throw new Error("No se pudieron cargar las citas");
      }

      const data = await response.json();
      setAppointments(data);
    } catch (error) {
      console.error(error);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }

  // Load active technicians for appointment reassignment
  async function loadEmployees() {
    try {
      const response = await fetch("/api/employees");

      if (!response.ok) {
        throw new Error("No se pudieron cargar las técnicas");
      }

      const data = await response.json();
      setEmployees(data);
    } catch (error) {
      console.error(error);
    }
  }

  useEffect(() => {
    loadAppointments();
    loadEmployees();
  }, []);

  // Create the Filtered Appointments
  const appointmentsForDate = appointments.filter(
    (appointment) => appointment.date.slice(0, 10) === selectedDate,
  );

  // Collect finalized sales once for the selected agenda date.
  // Multiple appointment blocks may reference the same sale.
  // This does not modify the original appointment information.
  const finalizedSalesForDate = getUniqueFinalizedSales(appointmentsForDate);

  // Classify each finalized service exactly once.
  // Keep appointment-linked items separate from items whose
  // individual appointment ownership cannot be verified.
  const classifiedFinalizedSales = finalizedSalesForDate.map((sale) => {
    const classification = classifyFinalizedSaleItems(
      sale,
      appointmentsForDate,
    );

    return {
      ...sale,
      assignedItems: classification.assignedItems,
      unassignedItems: classification.unassignedItems,
    };
  });

  // Finalized checkout items safely attributed to one appointment.
  // Never infer ownership of ambiguous or legacy sale items.
  function getCompletedAppointmentItems(appointmentId: number) {
    return classifiedFinalizedSales.flatMap((sale) =>
      sale.assignedItems
        .filter((entry) => entry.appointmentId === appointmentId)
        .map((entry) => entry.item),
    );
  }

  // Count how many appointment blocks belong to the same customer booking
  function getBookingAppointmentCount(bookingId: number | null) {
    if (bookingId === null) {
      return 1;
    }

    return appointmentsForDate.filter(
      (appointment) => appointment.bookingId === bookingId,
    ).length;
  }

  function getBookingAppointmentPosition(
    appointmentId: number,
    bookingId: number | null,
  ) {
    if (bookingId === null) {
      return null;
    }

    const bookingAppointments = appointmentsForDate
      .filter((appointment) => appointment.bookingId === bookingId)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    const index = bookingAppointments.findIndex(
      (appointment) => appointment.id === appointmentId,
    );

    return index >= 0 ? index + 1 : null;
  }

  const technicianOptions = Array.from(
    new Map(
      appointmentsForDate.map(
        (appointment) =>
          [appointment.employeeId, appointment.employee.name] as const,
      ),
    ),
  ).sort(([, first], [, second]) => first.localeCompare(second, "es-CO"));

  const visibleAppointments = appointmentsForDate.filter(
    (appointment) =>
      selectedEmployeeId === "" ||
      String(appointment.employeeId) === selectedEmployeeId,
  );

  // Group complete customer reservations before applying technician filters.
  const appointmentsByReservation = new Map<string, Appointment[]>();

  const sortedAppointments = [...appointmentsForDate].sort(
    (a, b) => a.startTime.localeCompare(b.startTime) || a.id - b.id,
  );

  for (const appointment of sortedAppointments) {
    const groupKey =
      appointment.bookingId !== null
        ? `booking-${appointment.bookingId}`
        : `appointment-${appointment.id}`;

    if (!appointmentsByReservation.has(groupKey)) {
      appointmentsByReservation.set(groupKey, []);
    }

    appointmentsByReservation.get(groupKey)!.push(appointment);
  }

  // Preserve the entire reservation when filtering by technician.
  const reservationGroups = Array.from(
    appointmentsByReservation,
    ([key, groupAppointments]) => ({
      key,
      bookingId: groupAppointments[0].bookingId,
      customer: groupAppointments[0].customer,
      appointments: groupAppointments,
    }),
  ).filter(
    (group) =>
      selectedEmployeeId === "" ||
      group.appointments.some(
        (appointment) => String(appointment.employeeId) === selectedEmployeeId,
      ),
  );
  // Open a specific reservation from Reception notifications
  // or recent-booking links.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const bookingId = Number(params.get("bookingId"));
    const requestedDate = params.get("date");

    if (
      !Number.isSafeInteger(bookingId) ||
      bookingId <= 0 ||
      !requestedDate ||
      !/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)
    ) {
      return;
    }

    if (selectedDate !== requestedDate) {
      setSelectedDate(requestedDate);
      return;
    }

    const matchingAppointment = appointments.find(
      (appointment) =>
        appointment.bookingId === bookingId &&
        appointment.date.slice(0, 10) === requestedDate,
    );

    if (!matchingAppointment) return;

    // A previously selected technician must not hide this booking.
    if (selectedEmployeeId !== "") {
      setSelectedEmployeeId("");
      return;
    }

    const groupKey = `booking-${bookingId}`;

    setExpandedBookingGroups((current) =>
      current.includes(groupKey) ? current : [...current, groupKey],
    );

    const targetId = `staff-booking-${bookingId}`;

    requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
  }, [appointments, selectedDate, selectedEmployeeId]);

  // Permanently delete an unfinished appointment created by mistake.
  async function deleteAppointment(appointmentId: number) {
    try {
      const response = await fetch(`/api/appointments/${appointmentId}`, {
        method: "DELETE",
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "No se pudo eliminar la cita.");
      }

      await loadAppointments();
    } catch (error) {
      console.error("Appointment deletion failed:", error);

      window.alert(
        error instanceof Error ? error.message : "No se pudo eliminar la cita.",
      );
    }
  }

  // Add the status update function
  async function updateAppointmentStatus(
    appointmentId: number,
    status: string,
  ) {
    try {
      const response = await fetch(
        `/api/appointments/${appointmentId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ status }),
        },
      );

      if (!response.ok) {
        throw new Error("No se pudo actualizar la cita");
      }

      setAppointments((current) =>
        current.map((appointment) =>
          appointment.id === appointmentId
            ? { ...appointment, status }
            : appointment,
        ),
      );
    } catch (error) {
      console.error(error);
    }
  }

  async function checkInBooking(
    bookingId: number,
    action: "CHECK_IN" | "UNDO_CHECK_IN" | "CANCEL" = "CHECK_IN",
  ) {
    if (checkingInBookingId !== null) return;

    const actionErrors = {
      CHECK_IN: "No se pudo registrar la llegada del cliente.",
      UNDO_CHECK_IN: "No se pudo deshacer la llegada del cliente.",
      CANCEL: "No se pudo cancelar la reserva.",
    };

    setCheckingInBookingId(bookingId);

    try {
      const response = await fetch(
        `/api/bookings/${bookingId}/check-in?action=${action}`,
        {
          method: "PATCH",
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || actionErrors[action]);
      }

      // Refresh all services, including those assigned to other technicians.
      await loadAppointments();
    } catch (error) {
      console.error("Booking action failed:", error);

      window.alert(
        error instanceof Error ? error.message : actionErrors[action],
      );
    } finally {
      setCheckingInBookingId(null);
    }
  }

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

  return (
    <main className="min-h-screen bg-neutral-100 p-6">
      {showScheduleManager && (
        <ScheduleManager
          initialDate={selectedDate}
          onClose={() => setShowScheduleManager(false)}
          onChanged={loadAppointments}
        />
      )}
      {confirmedStaffBooking && (
        <StaffBookingConfirmation
          booking={confirmedStaffBooking}
          onClose={() => {
            setConfirmedStaffBooking(null);
          }}
          onNewBooking={() => {
            setConfirmedStaffBooking(null);

            setQuickBookingCustomer(null);
            setQuickBookingServices([]);
            setQuickBookingDate(selectedDate);
            setQuickBookingTime("10:00");
            setQuickBookingCustomTime(false);
            setQuickBookingError("");

            quickBookingSubmissionRef.current = null;

            setQuickBookingWhatsappConsent(false);
            setShowQuickBooking(true);
          }}
        />
      )}

      {showQuickBooking && (
        <QuickBookingModal
          customer={quickBookingCustomer}
          services={quickBookingServices}
          date={quickBookingDate}
          time={quickBookingTime}
          customTime={quickBookingCustomTime}
          saving={quickBookingSaving}
          error={quickBookingError}
          whatsappConsent={quickBookingWhatsappConsent}
          onWhatsappConsentChange={setQuickBookingWhatsappConsent}
          onCustomerChange={(customer) => {
            setQuickBookingWhatsappConsent(false);
            setQuickBookingCustomer(customer);
          }}
          onServicesChange={setQuickBookingServices}
          onDateChange={setQuickBookingDate}
          onTimeChange={setQuickBookingTime}
          onCustomTimeChange={setQuickBookingCustomTime}
          onClose={() => {
            setShowQuickBooking(false);
            setQuickBookingCustomer(null);
            setQuickBookingServices([]);
          }}
          onCancel={() => {
            setShowQuickBooking(false);
            setQuickBookingCustomer(null);
            setQuickBookingServices([]);
            setQuickBookingError("");
            quickBookingSubmissionRef.current = null;
          }}
          onConfirm={confirmQuickBooking}
        />
      )}

      <div className="mx-auto max-w-7xl">
        {/* Shared responsive navigation */}
        <InternalHeader userRole={userRole} userName={userName} />

        {/* Agenda page heading */}
        <section className="mt-7 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#1F5A43]">
              TEFF Staff
            </p>

            <h1 className="mt-1 text-3xl font-bold tracking-tight text-neutral-900 sm:text-4xl">
              Agenda
            </h1>

            <p className="mt-2 text-sm text-neutral-600">
              Gestiona las citas del salón
            </p>
          </div>

          {(userRole === "OWNER" || userRole === "RECEPTIONIST") && (
            <button
              type="button"
              onClick={() => {
                setQuickBookingDate(selectedDate);
                setQuickBookingTime("10:00");
                setQuickBookingCustomTime(false);
                setQuickBookingError("");
                setQuickBookingWhatsappConsent(false);
                setShowQuickBooking(true);
              }}
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#1F5A43] px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#174632] sm:self-center"
            >
              + Nueva cita
            </button>
          )}
        </section>

        <div className="mt-6 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <label
              htmlFor="staff-date"
              className="text-sm font-semibold text-neutral-800"
            >
              Fecha de la agenda
            </label>

            <span className="hidden text-xs text-neutral-500 sm:inline">
              Selecciona el día y la técnica
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              type="button"
              aria-label="Día anterior"
              onClick={() => setSelectedDate((date) => addTeffDays(date, -1))}
              className="min-h-11 min-w-11 rounded-xl border border-neutral-300 bg-white text-xl text-black hover:bg-neutral-100"
            >
              ‹
            </button>

            <input
              id="staff-date"
              type="date"
              value={selectedDate}
              onChange={(event) => {
                if (event.target.value) setSelectedDate(event.target.value);
              }}
              className="min-h-11 rounded-xl border border-neutral-300 bg-white px-3 text-black"
            />

            <button
              type="button"
              aria-label="Día siguiente"
              onClick={() => setSelectedDate((date) => addTeffDays(date, 1))}
              className="min-h-11 min-w-11 rounded-xl border border-neutral-300 bg-white text-xl text-black hover:bg-neutral-100"
            >
              ›
            </button>

            <button
              type="button"
              onClick={() => setSelectedDate(getTeffToday())}
              className="min-h-11 rounded-xl bg-green-50 px-4 text-sm font-semibold text-[#174632] hover:bg-green-100"
            >
              Hoy
            </button>
            <select
              aria-label="Filtrar agenda por técnica"
              value={selectedEmployeeId}
              onChange={(event) => setSelectedEmployeeId(event.target.value)}
              className="min-h-11 max-w-full rounded-xl border border-neutral-300 bg-white px-3 text-sm font-semibold text-black"
            >
              <option value="">Todas las técnicas</option>
              {selectedEmployeeId !== "" &&
                !technicianOptions.some(
                  ([id]) => String(id) === selectedEmployeeId,
                ) && (
                  <option value={selectedEmployeeId}>
                    Técnica sin citas este día
                  </option>
                )}
              {technicianOptions.map(([id, name]) => (
                <option key={id} value={String(id)}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          {(userRole === "OWNER" || userRole === "RECEPTIONIST") && (
            <button
              type="button"
              onClick={() => setShowScheduleManager(true)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:border-[#1F5A43] hover:bg-green-50 hover:text-[#174632]"
            >
              <CalendarOff size={18} strokeWidth={1.8} aria-hidden="true" />
              Gestionar horarios
            </button>
          )}

          <Link
            href={`/staff/checkout/group?date=${selectedDate}`}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:border-[#1F5A43] hover:bg-green-50"
          >
            <UsersRound size={18} strokeWidth={1.8} aria-hidden="true" />
            Cobro grupal
          </Link>

          <Link
            href="/staff/historical"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:border-[#1F5A43] hover:bg-green-50"
          >
            <History size={18} strokeWidth={1.8} aria-hidden="true" />
            Registrar servicio anterior
          </Link>

          <Link
            href="/staff/upcoming"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:border-[#1F5A43] hover:bg-green-50"
          >
            <CalendarDays size={18} strokeWidth={1.8} aria-hidden="true" />
            Ver próximas citas
          </Link>
        </div>

        <div className="mt-8 space-y-4">
          {isLoading && (
            <p className="text-sm text-neutral-600">Cargando Citas...</p>
          )}

          {loadError && (
            <div className="space-y-2">
              <p className="text-sm text-red-600">
                No se pudieron cargar las citas. Intenta nuevamente.
              </p>

              <button
                onClick={loadAppointments}
                className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-black"
              >
                Reintentar
              </button>
            </div>
          )}

          {!isLoading && !loadError && visibleAppointments.length === 0 && (
            <div className="rounded-2xl border border-neutral-200 bg-white px-5 py-12 text-center shadow-sm sm:py-16">
              {/* TEFF empty calendar illustration */}
              <svg
                viewBox="0 0 240 190"
                role="img"
                aria-label="Calendario sin citas"
                className="mx-auto mb-6 h-40 w-52 sm:h-44 sm:w-60"
              >
                <ellipse cx="120" cy="104" rx="102" ry="73" fill="#F9EFF0" />
                <ellipse
                  cx="155"
                  cy="126"
                  rx="63"
                  ry="49"
                  fill="#F5E5E8"
                  opacity="0.85"
                />

                <rect
                  x="57"
                  y="47"
                  width="126"
                  height="111"
                  rx="17"
                  fill="white"
                  stroke="#D9B4BB"
                  strokeWidth="3"
                />
                <path
                  d="M57 64a17 17 0 0 1 17-17h92a17 17 0 0 1 17 17v21H57V64Z"
                  fill="#1F5A43"
                />

                <rect
                  x="82"
                  y="36"
                  width="10"
                  height="29"
                  rx="5"
                  fill="#E7BCC4"
                />
                <rect
                  x="148"
                  y="36"
                  width="10"
                  height="29"
                  rx="5"
                  fill="#E7BCC4"
                />

                {[
                  [81, 100],
                  [108, 100],
                  [135, 100],
                  [81, 124],
                  [108, 124],
                  [135, 124],
                ].map(([x, y]) => (
                  <rect
                    key={`${x}-${y}`}
                    x={x}
                    y={y}
                    width="17"
                    height="16"
                    rx="4"
                    fill="#F0DFE2"
                  />
                ))}

                <circle cx="174" cy="139" r="30" fill="#1F5A43" />
                <path
                  d="m161 139 9 9 19-20"
                  fill="none"
                  stroke="white"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                <path
                  d="m192 27 5-13 M208 41l11-9 M211 59l15-3"
                  fill="none"
                  stroke="#1F5A43"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              </svg>

              <h2 className="text-xl font-bold tracking-tight text-neutral-900 sm:text-2xl">
                No hay citas para esta fecha
              </h2>

              <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-neutral-600 sm:text-base">
                {selectedEmployeeId
                  ? "Esta técnica no tiene citas registradas para el día seleccionado."
                  : "Aún no tienes citas registradas para el día seleccionado."}
              </p>

              {(userRole === "OWNER" || userRole === "RECEPTIONIST") && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickBookingDate(selectedDate);
                    setQuickBookingTime("10:00");
                    setQuickBookingCustomTime(false);
                    setQuickBookingError("");
                    setQuickBookingWhatsappConsent(false);
                    setShowQuickBooking(true);
                  }}
                  className="mt-7 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#1F5A43] px-7 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#174632]"
                >
                  + Nueva cita
                </button>
              )}
            </div>
          )}

          {[false, true].map((completedSection) => {
            const groups = reservationGroups.filter((group) => {
              const hasCompleted = group.appointments.some(
                (item) => item.status === "COMPLETED",
              );

              const allFinished = group.appointments.every((item) =>
                ["COMPLETED", "CANCELLED", "NO_SHOW"].includes(item.status),
              );

              return (hasCompleted && allFinished) === completedSection;
            });

            if (groups.length === 0) return null;

            const cards = groups.map((group) => {
              const bookingId = group.bookingId;

              const isMultiServiceBooking =
                bookingId !== null && group.appointments.length > 1;

              const isExpanded = expandedBookingGroups.includes(group.key);

              // Cancelled services must not prevent checkout.
              const activeAppointments = group.appointments.filter(
                (item) => item.status !== "CANCELLED",
              );

              const hasFinalizedServices = group.appointments.some(
                (item) =>
                  item.status === "COMPLETED" ||
                  item.saleAppointments.length > 0,
              );

              const hasBookedServices = activeAppointments.some(
                (item) => item.status === "BOOKED",
              );

              const hasArrivedServices = activeAppointments.some(
                (item) =>
                  item.status === "CHECKED_IN" || item.status === "IN_PROGRESS",
              );

              const hasCancellableServices = activeAppointments.some((item) =>
                ["REQUESTED", "BOOKED", "CHECKED_IN", "IN_PROGRESS"].includes(
                  item.status,
                ),
              );

              const readyForCheckout =
                !hasFinalizedServices &&
                activeAppointments.length > 0 &&
                activeAppointments.every(
                  (item) =>
                    item.status === "CHECKED_IN" ||
                    item.status === "IN_PROGRESS",
                );

              const isBusy = checkingInBookingId !== null;

              const bookedTotal = activeAppointments
                .filter((item) => item.status !== "NO_SHOW")
                .reduce(
                  (total, item) =>
                    total +
                    item.appointmentServices.reduce(
                      (sum, service) => sum + service.bookedPrice,
                      0,
                    ) +
                    item.appointmentAddons.reduce(
                      (sum, addon) => sum + addon.bookedPrice,
                      0,
                    ),
                  0,
                );

              const serviceCount = group.appointments.reduce(
                (total, item) => total + item.appointmentServices.length,
                0,
              );

              function renderAppointmentCard(appointment: Appointment) {
                return (
                  <AppointmentCard
                    key={appointment.id}
                    appointment={appointment}
                    compact={isMultiServiceBooking}
                    userRole={userRole}
                    employees={employees}
                    bookingAppointmentCount={getBookingAppointmentCount(
                      appointment.bookingId,
                    )}
                    bookingAppointmentPosition={getBookingAppointmentPosition(
                      appointment.id,
                      appointment.bookingId,
                    )}
                    finalizedItems={getCompletedAppointmentItems(
                      appointment.id,
                    )}
                    reassigningAppointmentId={reassigningAppointmentId}
                    reschedulingAppointmentId={reschedulingAppointmentId}
                    onReassignEmployee={reassignEmployee}
                    onRescheduleAppointment={rescheduleAppointment}
                    onUpdateStatus={updateAppointmentStatus}
                    onDeleteAppointment={deleteAppointment}
                  />
                );
              }

              return (
                <div
                  key={group.key}
                  id={
                    bookingId !== null
                      ? `staff-booking-${bookingId}`
                      : undefined
                  }
                  className="scroll-mt-24"
                >
                  {!isMultiServiceBooking ? (
                    renderAppointmentCard(group.appointments[0])
                  ) : (
                    <article className="rounded-xl border-l-4 border-[#1F5A43] bg-white p-5 shadow-sm">
                      {/* Show customer information only once per reservation. */}
                      <Link
                        href={`/staff/customers/${group.customer.id}`}
                        className="break-words text-lg font-bold text-black hover:underline"
                      >
                        {group.customer.name}
                      </Link>
                      <span className="ml-2">
                        <BookingDetailsBadge
                          appointment={group.appointments[0]}
                        />
                      </span>

                      <p className="mt-1 text-sm text-neutral-500">
                        Reserva #{bookingId} · {serviceCount}{" "}
                        {serviceCount === 1 ? "servicio" : "servicios"}
                      </p>

                      <p className="mt-1 text-sm text-neutral-500">
                        {group.customer.phone}
                      </p>

                      {bookingId !== null &&
                        group.appointments[0].hasDesignPhoto && (
                          <div className="mt-3">
                            <BookingDesignPhotoViewer bookingId={bookingId} />
                          </div>
                        )}

                      {/* Compact summary of every service and technician. */}
                      <div className="mt-4 divide-y divide-neutral-200 border-y border-neutral-200">
                        {group.appointments.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-start gap-3 py-4"
                          >
                            <div className="w-20 shrink-0">
                              <p className="text-sm font-semibold text-black">
                                {formatTime(item.startTime)}
                              </p>

                              <p className="mt-1 text-xs text-neutral-500">
                                {item.duration} min
                              </p>
                            </div>

                            <div className="min-w-0 flex-1">
                              {item.appointmentServices.map((entry) => (
                                <div
                                  key={entry.service.id}
                                  className="flex flex-wrap justify-between gap-x-3 gap-y-1"
                                >
                                  <p className="break-words text-sm font-semibold text-black">
                                    {entry.service.nameEs}
                                  </p>

                                  <span className="text-sm font-medium text-black">
                                    ${entry.bookedPrice.toLocaleString("es-CO")}
                                  </span>
                                </div>
                              ))}

                              {item.appointmentAddons.map((entry) => (
                                <div
                                  key={entry.addon.id}
                                  className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs text-neutral-500"
                                >
                                  <span>+ {entry.addon.nameEs}</span>
                                  <span>
                                    ${entry.bookedPrice.toLocaleString("es-CO")}
                                  </span>
                                </div>
                              ))}

                              <p className="mt-2 break-words text-sm text-neutral-600">
                                {item.employee.name}
                              </p>

                              <div className="mt-2">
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
                        ))}
                      </div>

                      {!hasFinalizedServices && (
                        <div className="mt-4 flex items-center justify-between">
                          <span className="text-sm text-neutral-600">
                            Total reservado
                          </span>

                          <span className="text-lg font-bold text-black">
                            ${bookedTotal.toLocaleString("es-CO")}
                          </span>
                        </div>
                      )}

                      {/* One primary action for the complete reservation. */}
                      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                        {hasBookedServices && !hasFinalizedServices && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void checkInBooking(bookingId!)}
                            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            {checkingInBookingId === bookingId
                              ? "Procesando..."
                              : "Cliente Llegó"}
                          </button>
                        )}

                        {readyForCheckout && (
                          <Link
                            href={`/staff/checkout/${activeAppointments[0].id}`}
                            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#1F5A43] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#174632]"
                          >
                            Finalizar Servicio
                          </Link>
                        )}

                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => {
                            setExpandedBookingGroups((current) =>
                              current.includes(group.key)
                                ? current.filter((key) => key !== group.key)
                                : [...current, group.key],
                            );
                          }}
                          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-neutral-300 bg-white px-5 py-2.5 text-sm font-semibold text-black hover:bg-neutral-50"
                        >
                          {isExpanded
                            ? "Ocultar gestión −"
                            : "Gestionar reserva +"}
                        </button>
                      </div>

                      {/* Recovery and individual service controls stay collapsed. */}
                      {isExpanded && (
                        <div className="mt-4 space-y-3 border-t border-neutral-200 pt-4">
                          {group.appointments.map(renderAppointmentCard)}

                          {!hasFinalizedServices && hasCancellableServices && (
                            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                              {hasArrivedServices && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        "¿Deseas deshacer la llegada del cliente para todos los servicios de esta reserva?",
                                      )
                                    ) {
                                      void checkInBooking(
                                        bookingId!,
                                        "UNDO_CHECK_IN",
                                      );
                                    }
                                  }}
                                  className="min-h-11 rounded-xl border border-neutral-300 bg-white px-5 py-2.5 text-sm font-semibold text-black hover:bg-neutral-50 disabled:opacity-50"
                                >
                                  Deshacer Llegada
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      "¿Seguro que deseas cancelar toda esta reserva? Se cancelarán todos sus servicios pendientes.",
                                    )
                                  ) {
                                    void checkInBooking(bookingId!, "CANCEL");
                                  }
                                }}
                                className="min-h-11 rounded-xl border border-red-200 bg-white px-5 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                Cancelar Cita
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  )}
                </div>
              );
            });

            if (!completedSection) {
              return (
                <section key="active" className="space-y-4">
                  <h2 className="text-xl font-bold text-black">
                    Citas del día
                  </h2>

                  {cards}
                </section>
              );
            }

            return (
              <details
                key={`completed-${selectedDate}`}
                className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4 sm:p-5"
              >
                <summary className="cursor-pointer text-xl font-bold text-black">
                  Citas completadas
                </summary>

                <div className="mt-4 space-y-4">{cards}</div>
              </details>
            );
          })}

          {/* Finalized sales for the selected appointment date */}
          <FinalizedSalesSection
            sales={classifiedFinalizedSales}
            isLoading={isLoading}
            loadError={loadError}
          />
        </div>
      </div>
    </main>
  );
}
