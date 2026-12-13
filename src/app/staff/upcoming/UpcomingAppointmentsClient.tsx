"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppointmentManagementControls from "../AppointmentManagementControls";
import UpcomingCalendar from "./UpcomingCalendar";
import { buildReservationReschedulePlan } from "@/lib/appointments/reservation-reschedule-plan";
import { useAppointmentScheduling } from "../useAppointmentScheduling";
import { groupCustomerVisits } from "@/lib/customers/group-customer-visits";
import Link from "next/link";
import BookingDetailsBadge from "../BookingDetailsBadge";
import BookingDesignPhotoViewer from "../BookingDesignPhotoViewer";
import {
  Search,
  X,
  SlidersHorizontal,
  ChevronDown,
  RotateCcw,
  CalendarDays,
  List,
  Scissors,
  UsersRound,
  TrendingUp,
  MessageCircleMore,
  ChevronsDown,
  ChevronsUp,
  Award,
  CalendarX2,
  TriangleAlert,
} from "lucide-react";
import { normalizePhoneNumber } from "@/lib/phone";
import {
  STAFF_SERVICE_CATEGORIES,
  getStaffServiceCategory,
} from "@/lib/services/staff-category-style";
import {
  addTeffDays,
  getTeffCurrentMinutes,
  getTeffToday,
} from "@/lib/datetime";

type Appointment = {
  id: number;
  bookingId: number | null;
  bookingDetailsCount: number;
  isRewardsMember?: boolean;
  hasDesignPhoto?: boolean;

  saleAppointments: {
    sale: {
      id: number;
      finalTotal: number;
    };
  }[];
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
      category: string;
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
};

function timeToMinutes(time: string) {
  const [hours, minutes] = time.slice(0, 5).split(":").map(Number);

  return hours * 60 + minutes;
}

function formatTime(time: string) {
  const [hours, minutes] = time.slice(0, 5).split(":").map(Number);

  const suffix = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 || 12;

  return `${displayHour}:${minutes.toString().padStart(2, "0")} ${suffix}`;
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year:
      date.slice(0, 4) === getTeffToday().slice(0, 4) ? undefined : "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date.slice(0, 10)}T12:00:00.000Z`));
}

function ReservationRescheduleEditor({
  bookingId,
  services,
  onSaved,
}: {
  bookingId: number;
  services: Appointment[];
  onSaved: () => Promise<void>;
}) {
  const first = services[0];
  const originalDate = first.date.slice(0, 10);
  const originalTime = first.startTime.slice(0, 5);

  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(originalDate);
  const [time, setTime] = useState(originalTime);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const hasChanges = date !== originalDate || time !== originalTime;

  const plan = useMemo(() => {
    if (!date || !time) return null;

    try {
      return buildReservationReschedulePlan(services, date, time);
    } catch {
      return null;
    }
  }, [services, date, time]);

  function reset() {
    setDate(originalDate);
    setTime(originalTime);
    setError("");
    setOpen(false);
  }

  async function save() {
    if (!plan || !hasChanges || saving) return;

    setSaving(true);
    setError("");

    try {
      let overrideOverlap = false;
      let overrideOutsideHours = false;

      for (let attempt = 0; attempt < 3; attempt++) {
        const response = await fetch(`/api/bookings/${bookingId}/schedule`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            date,
            startTime: time,
            overrideOverlap,
            overrideOutsideHours,
            expectedAppointments: services.map((service) => ({
              id: service.id,
              employeeId: service.employeeId,
              date: service.date.slice(0, 10),
              startTime: service.startTime,
              duration: service.duration,
              status: service.status,
            })),
          }),
        });

        const data = await response.json();

        if (response.ok) {
          reset();
          await onSaved();
          return;
        }

        if (
          response.status === 409 &&
          data.conflictType === "OUTSIDE_HOURS" &&
          !overrideOutsideHours
        ) {
          const confirmed = window.confirm(
            "Uno o más servicios están fuera del horario habitual del salón.\n\n¿Deseas continuar?",
          );

          if (!confirmed) return;

          overrideOutsideHours = true;
          continue;
        }

        if (
          response.status === 409 &&
          data.conflictType === "APPOINTMENT" &&
          !overrideOverlap
        ) {
          const confirmed = window.confirm(
            "Uno o más servicios se superponen con otras citas.\n\n¿Deseas continuar?",
          );

          if (!confirmed) return;

          overrideOverlap = true;
          continue;
        }

        setError(data.error || "No se pudo reprogramar la reserva.");
        return;
      }

      setError("Actualiza la agenda e inténtalo nuevamente.");
    } catch {
      setError(
        "No se pudo confirmar el cambio. Actualiza la agenda antes de volver a intentarlo.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="border-t border-neutral-100 px-4 py-3 sm:px-5">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#1F5A43] bg-white px-4 py-3 text-sm font-semibold text-[#1F5A43] hover:bg-[#F4F8F5]"
        >
          <CalendarDays size={17} />
          Reprogramar reserva
        </button>
      ) : (
        <div className="space-y-4 rounded-2xl border border-[#D7E6DD] bg-[#F4F8F5] p-4">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-[#1F5A43]">
              <CalendarDays size={18} />
              Reprogramar reserva
            </h3>

            <p className="mt-1 text-sm text-neutral-600">
              Se moverán los {services.length} servicios conservando las
              técnicas y los intervalos originales.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm font-semibold text-neutral-800">
              Nueva fecha
              <input
                type="date"
                min={getTeffToday()}
                value={date}
                disabled={saving}
                onChange={(event) => {
                  setDate(event.target.value);
                  setError("");
                }}
                className="mt-2 min-h-12 w-full min-w-0 rounded-xl border border-neutral-300 bg-white px-3 py-3 text-base font-normal text-neutral-900"
              />
            </label>

            <label className="min-w-0 text-sm font-semibold text-neutral-800">
              Nueva hora de inicio
              <input
                type="time"
                step={60}
                value={time}
                disabled={saving}
                onChange={(event) => {
                  setTime(event.target.value);
                  setError("");
                }}
                className="mt-2 min-h-12 w-full min-w-0 rounded-xl border border-neutral-300 bg-white px-3 py-3 text-base font-normal text-neutral-900"
              />
            </label>
          </div>

          {plan && (
            <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
              <div className="border-b border-neutral-100 px-4 py-3">
                <p className="text-sm font-bold text-neutral-900">
                  Vista previa
                </p>

                <p className="mt-1 text-sm text-neutral-500">
                  {formatDate(originalDate)}
                </p>

                <p className="mt-1 text-sm font-semibold text-[#1F5A43]">
                  → {formatDate(date)}
                </p>
              </div>

              <div className="divide-y divide-neutral-100">
                {plan.appointments.map((proposed) => {
                  const original = services.find(
                    (service) => service.id === proposed.id,
                  );

                  if (!original) return null;

                  return (
                    <div key={proposed.id} className="space-y-2 px-4 py-3">
                      <p className="text-sm font-bold text-neutral-900">
                        {original.appointmentServices
                          .map((item) => item.service.nameEs)
                          .join(" + ")}
                      </p>

                      <p className="text-xs text-neutral-600">
                        {original.employee.name} · {original.duration} min
                      </p>

                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="text-neutral-500">
                          {formatTime(original.startTime)}
                        </span>

                        <span className="text-neutral-400">→</span>

                        <span className="rounded-lg bg-[#E4F0E8] px-2 py-1 font-bold text-[#1F5A43]">
                          {formatTime(proposed.startTime)}
                        </span>
                      </div>

                      {proposed.outsideHours && (
                        <p className="text-xs font-medium text-amber-700">
                          Fuera del horario habitual
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!plan && date && time && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
              El horario seleccionado no permite completar todos los servicios
              durante el mismo día.
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}

          <button
            type="button"
            disabled={saving || !plan || !hasChanges || date < getTeffToday()}
            onClick={save}
            className="min-h-12 w-full rounded-xl bg-[#1F5A43] px-4 py-3 text-sm font-bold text-white hover:bg-[#174632] disabled:opacity-40"
          >
            {saving ? "Reprogramando..." : "Confirmar reprogramación"}
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={reset}
            className="min-h-11 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm font-semibold text-neutral-700 disabled:opacity-50"
          >
            Cancelar
          </button>
        </div>
      )}
    </div>
  );
}

function ReservationCancellation({
  bookingId,
  services,
  onCancelled,
}: {
  bookingId: number;
  services: Appointment[];
  onCancelled: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const first = services[0];

  async function cancelReservation() {
    if (saving) return;

    setSaving(true);
    setError("");

    try {
      const response = await fetch(
        `/api/bookings/${bookingId}/check-in?action=CANCEL_UPCOMING`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            expectedAppointments: services.map((service) => ({
              id: service.id,
              employeeId: service.employeeId,
              date: service.date.slice(0, 10),
              startTime: service.startTime,
              duration: service.duration,
              status: service.status,
            })),
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "No se pudo cancelar la reserva.");
        return;
      }

      setOpen(false);
      await onCancelled();
    } catch {
      setError(
        "No se pudo confirmar la cancelación. Actualiza la agenda antes de volver a intentarlo.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="border-t border-neutral-100 px-4 py-3 sm:px-5">
      {!open ? (
        <button
          type="button"
          onClick={() => {
            setError("");
            setOpen(true);
          }}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-3 text-sm font-semibold text-red-700 hover:bg-red-50"
        >
          <CalendarX2 size={17} />
          Cancelar reserva
        </button>
      ) : (
        <div className="space-y-4 rounded-2xl border border-red-200 bg-red-50 p-4">
          <div className="flex items-start gap-3">
            <div className="shrink-0 rounded-xl bg-red-100 p-2.5 text-red-700">
              <TriangleAlert size={21} />
            </div>

            <div>
              <h3 className="text-base font-bold text-red-900">
                ¿Cancelar esta reserva?
              </h3>

              <p className="mt-1 text-sm text-red-800">
                Se cancelarán todos los servicios de la reserva y se liberarán
                sus horarios.
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-red-100 bg-white">
            <div className="border-b border-neutral-100 px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="break-words font-bold text-neutral-900">
                  {first.customer.name}
                </p>

                <span className="shrink-0 rounded-lg bg-neutral-100 px-2 py-1 text-xs font-semibold text-neutral-600">
                  #{bookingId}
                </span>
              </div>

              <p className="mt-1 text-sm text-neutral-600 first-letter:uppercase">
                {formatDate(first.date)}
              </p>
            </div>

            <div className="divide-y divide-neutral-100">
              {services.map((service) => (
                <div
                  key={service.id}
                  className="flex items-start gap-4 px-4 py-3"
                >
                  <div className="shrink-0">
                    <p className="text-sm font-bold text-neutral-900">
                      {formatTime(service.startTime)}
                    </p>

                    <p className="mt-1 text-xs text-neutral-500">
                      {service.duration} min
                    </p>
                  </div>

                  <div className="min-w-0">
                    {service.appointmentServices.map((item, index) => (
                      <p
                        key={`${item.service.id}-${index}`}
                        className="break-words text-sm font-semibold text-neutral-900"
                      >
                        {item.service.nameEs}
                      </p>
                    ))}

                    {service.appointmentAddons.map((item, index) => (
                      <p
                        key={`${item.addon.id}-${index}`}
                        className="mt-0.5 text-xs text-neutral-500"
                      >
                        + {item.addon.nameEs}
                      </p>
                    ))}

                    <p className="mt-1 text-sm text-neutral-600">
                      {service.employee.name}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <p className="text-xs font-medium text-red-800">
            Esta acción no se puede deshacer desde esta pantalla.
          </p>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-white p-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setOpen(false);
                setError("");
              }}
              className="min-h-12 rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-50"
            >
              Mantener reserva
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={cancelReservation}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-3 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-50"
            >
              <CalendarX2 size={17} />

              {saving ? "Cancelando..." : "Sí, cancelar reserva"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type UpcomingAppointmentsClientProps = {
  isOwner: boolean;
  employees: {
    id: number;
    name: string;
    employeeServices: {
      serviceId: number;
    }[];
  }[];
};

export default function UpcomingAppointmentsClient({
  isOwner,
  employees,
}: UpcomingAppointmentsClientProps) {
  const [appointments, setAppointments] = useState<Appointment[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const loadAppointments = useCallback(async () => {
    try {
      setLoadError("");

      const response = await fetch("/api/appointments?mode=upcoming", {
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error("No se pudieron cargar las citas");
      }

      const data: Appointment[] = await response.json();

      setAppointments(data);
    } catch (error) {
      console.error(error);
      setLoadError("No se pudieron cargar las próximas citas.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  const {
    reassigningAppointmentId,
    reschedulingAppointmentId,
    reassignEmployee,
    rescheduleAppointment,
  } = useAppointmentScheduling(loadAppointments);

  // Search and date filters.
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("all");

  // Remember the preferred appointment view on this device.
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");

  const [selectedCalendarDate, setSelectedCalendarDate] = useState(() =>
    getTeffToday(),
  );

  useEffect(() => {
    try {
      const savedView = window.localStorage.getItem("teff-upcoming-view");

      if (savedView === "calendar") {
        setViewMode("calendar");
      }
    } catch {
      // Storage may be unavailable in private browsing.
    }
  }, []);

  function changeView(view: "list" | "calendar") {
    setViewMode(view);

    try {
      window.localStorage.setItem("teff-upcoming-view", view);
    } catch {
      // The view still works without persistent storage.
    }
  }

  function selectCalendarDate(date: string) {
    setSelectedCalendarDate(date);

    setCollapsedDates((previous) => previous.filter((item) => item !== date));
  }

  // Advanced appointment filters.
  const [showFilters, setShowFilters] = useState(false);

  // Track collapsed days independently.
  const [collapsedDates, setCollapsedDates] = useState<string[]>([]);

  function toggleDate(date: string) {
    setCollapsedDates((previous) =>
      previous.includes(date)
        ? previous.filter((item) => item !== date)
        : [...previous, date],
    );
  }
  const [employeeFilter, setEmployeeFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const activeFilterCount = [
    employeeFilter,
    categoryFilter,
    statusFilter,
    startDate || endDate,
  ].filter(Boolean).length;

  function clearFilters() {
    setSearch("");
    setDateFilter("all");
    setEmployeeFilter("");
    setCategoryFilter("");
    setStatusFilter("");
    setStartDate("");
    setEndDate("");
  }

  const today = getTeffToday();
  const currentMinutes = getTeffCurrentMinutes();

  const dateOptions = [
    { value: "all", label: "Todas" },
    { value: "today", label: "Hoy" },
    { value: "tomorrow", label: "Mañana" },
    { value: "week", label: "7 días" },
    { value: "month", label: "30 días" },
  ];

  // Allow searches with or without Spanish accents.
  function normalizeSearch(value: string) {
    return value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  const normalizedSearch = normalizeSearch(search);
  const searchDigits = search.replace(/\D/g, "");

  // Count completed visits using the customer profile rules.
  const customerVisitCounts = useMemo(() => {
    const history = new Map<number, Appointment[]>();

    for (const appointment of appointments) {
      if (appointment.status !== "COMPLETED") continue;

      const customerId = appointment.customer.id;
      const visits = history.get(customerId) ?? [];

      visits.push(appointment);
      history.set(customerId, visits);
    }

    const counts = new Map<number, number>();

    for (const [customerId, visits] of history) {
      counts.set(customerId, groupCustomerVisits(visits).length);
    }

    return counts;
  }, [appointments]);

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

  const upcomingAppointments = appointments
    .filter((appointment) => {
      const appointmentDate = appointment.date.slice(0, 10);

      if (appointmentDate > today) {
        return true;
      }

      if (appointmentDate < today) {
        return false;
      }

      return timeToMinutes(appointment.startTime) > currentMinutes;
    })
    .sort((a, b) => {
      const dateComparison = a.date.localeCompare(b.date);

      if (dateComparison !== 0) {
        return dateComparison;
      }

      return a.startTime.localeCompare(b.startTime);
    });

  // Only show technicians with upcoming appointments.
  const availableEmployees = Array.from(
    new Map(
      upcomingAppointments.map((appointment) => [
        appointment.employee.id,
        appointment.employee,
      ]),
    ).values(),
  ).sort((a, b) => a.name.localeCompare(b.name, "es"));

  function handleCalendarSelection(date: string) {
    const outsideDateFilter =
      (dateFilter === "today" && date !== today) ||
      (dateFilter === "tomorrow" && date !== addTeffDays(today, 1)) ||
      (dateFilter === "week" && date > addTeffDays(today, 6)) ||
      (dateFilter === "month" && date > addTeffDays(today, 29)) ||
      (startDate && date < startDate) ||
      (endDate && date > endDate);

    if (outsideDateFilter) {
      setDateFilter("all");
      setStartDate("");
      setEndDate("");
    }

    selectCalendarDate(date);
  }

  // Filter locally without additional database requests.
  const matchingAppointments = upcomingAppointments.filter((appointment) => {
    const date = appointment.date.slice(0, 10);

    if (dateFilter === "today" && date !== today) {
      return false;
    }

    if (dateFilter === "tomorrow" && date !== addTeffDays(today, 1)) {
      return false;
    }

    if (dateFilter === "week" && date > addTeffDays(today, 6)) {
      return false;
    }

    if (dateFilter === "month" && date > addTeffDays(today, 29)) {
      return false;
    }

    if (employeeFilter && String(appointment.employeeId) !== employeeFilter) {
      return false;
    }

    if (
      categoryFilter &&
      !appointment.appointmentServices.some(
        (item) => item.service.category === categoryFilter,
      )
    ) {
      return false;
    }

    if (statusFilter && appointment.status !== statusFilter) {
      return false;
    }

    // Include both dates in a custom date range.
    if (startDate && date < startDate) {
      return false;
    }

    if (endDate && date > endDate) {
      return false;
    }

    if (!normalizedSearch) {
      return true;
    }

    const customerName = normalizeSearch(appointment.customer.name);

    const phone = (appointment.customer.phone ?? "").replace(/\D/g, "");

    const bookingNumber = appointment.bookingId?.toString() ?? "";

    const isPhoneSearch = /^[+\d\s().-]+$/.test(search.trim());

    return (
      customerName.includes(normalizedSearch) ||
      (isPhoneSearch &&
        searchDigits.length > 0 &&
        phone.includes(searchDigits)) ||
      (bookingNumber !== "" &&
        bookingNumber === normalizedSearch.replace(/^#/, ""))
    );
  });

  const matchingAppointmentsByDate = matchingAppointments.reduce(
    (groups, appointment) => {
      const date = appointment.date.slice(0, 10);

      if (!groups[date]) {
        groups[date] = [];
      }

      groups[date].push(appointment);

      return groups;
    },
    {} as Record<string, Appointment[]>,
  );

  // Group appointments from the same reservation and day.
  function groupReservations(items: Appointment[]) {
    const groups = new Map<string, Appointment[]>();

    for (const appointment of items) {
      const key =
        appointment.bookingId !== null
          ? `booking-${appointment.bookingId}-${appointment.customer.id}`
          : `appointment-${appointment.id}`;

      const group = groups.get(key) ?? [];
      group.push(appointment);
      groups.set(key, group);
    }

    return Array.from(groups.values());
  }

  // Use the prices saved when the reservation was created.
  function getAppointmentTotal(appointment: Appointment) {
    const services = appointment.appointmentServices.reduce(
      (total, item) => total + item.bookedPrice,
      0,
    );

    const addons = appointment.appointmentAddons.reduce(
      (total, item) => total + item.bookedPrice,
      0,
    );

    return services + addons;
  }

  function formatCurrency(amount: number) {
    return new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency: "COP",
      maximumFractionDigits: 0,
    }).format(amount);
  }

  function getStatusStyle(status: string) {
    switch (status) {
      case "REQUESTED":
        return {
          label: "Pendiente",
          color: "bg-amber-100 text-amber-800",
        };

      case "CHECKED_IN":
        return {
          label: "Cliente llegó",
          color: "bg-blue-100 text-blue-800",
        };

      case "IN_PROGRESS":
        return {
          label: "En servicio",
          color: "bg-violet-100 text-violet-800",
        };

      case "COMPLETED":
        return {
          label: "Finalizada",
          color: "bg-neutral-100 text-neutral-700",
        };

      default:
        return {
          label: "Reservada",
          color: "bg-emerald-50 text-emerald-800",
        };
    }
  }

  // Count reservations rather than individual services.
  const calendarReservationCounts: Record<string, number> = Object.fromEntries(
    Object.entries(matchingAppointmentsByDate).map(([date, items]) => [
      date,
      groupReservations(items).length,
    ]),
  );

  // The calendar displays only the selected day's appointments.
  const filteredAppointments =
    viewMode === "calendar"
      ? (matchingAppointmentsByDate[selectedCalendarDate] ?? [])
      : matchingAppointments;

  const appointmentsByDate: Record<string, Appointment[]> =
    viewMode === "calendar"
      ? filteredAppointments.length > 0
        ? { [selectedCalendarDate]: filteredAppointments }
        : {}
      : matchingAppointmentsByDate;

  // Expand or collapse only dates matching the current filters.
  const visibleDates = Object.keys(appointmentsByDate);

  const allExpanded = visibleDates.every(
    (date) => !collapsedDates.includes(date),
  );

  const allCollapsed = visibleDates.every((date) =>
    collapsedDates.includes(date),
  );

  function expandAllDates() {
    setCollapsedDates((previous) =>
      previous.filter((date) => !visibleDates.includes(date)),
    );
  }

  function collapseAllDates() {
    setCollapsedDates((previous) =>
      Array.from(new Set([...previous, ...visibleDates])),
    );
  }

  // Calculate statistics from the currently visible results.
  const totalReservations = Object.values(appointmentsByDate).reduce(
    (total, items) => total + groupReservations(items).length,
    0,
  );

  const totalServices = filteredAppointments.reduce(
    (total, appointment) => total + appointment.appointmentServices.length,
    0,
  );

  // Count each customer once across the selected period.
  const uniqueCustomers = new Set(
    filteredAppointments.map((appointment) => appointment.customer.id),
  ).size;

  // Keep confirmed and pending revenue separate.
  const projectedRevenue = isOwner
    ? filteredAppointments
        .filter((appointment) =>
          ["BOOKED", "CHECKED_IN", "IN_PROGRESS"].includes(appointment.status),
        )
        .reduce(
          (total, appointment) => total + getAppointmentTotal(appointment),
          0,
        )
    : 0;

  const pendingRevenue = isOwner
    ? filteredAppointments
        .filter((appointment) => appointment.status === "REQUESTED")
        .reduce(
          (total, appointment) => total + getAppointmentTotal(appointment),
          0,
        )
    : 0;

  if (isLoading) {
    return (
      <p className="mt-8 text-sm text-neutral-500">
        Cargando próximas citas...
      </p>
    );
  }

  if (loadError) {
    return <p className="mt-8 text-sm text-red-700">{loadError}</p>;
  }

  return (
    <div className="mt-6">
      {/* Appointment view switcher */}
      <div className="mb-5 flex items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Vista de próximas citas"
          className="inline-flex rounded-2xl border border-neutral-200 bg-white p-1 shadow-sm"
        >
          <button
            type="button"
            aria-pressed={viewMode === "list"}
            onClick={() => changeView("list")}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
              viewMode === "list"
                ? "bg-[#1F5A43] text-white shadow-sm"
                : "text-neutral-600 hover:bg-neutral-100"
            }`}
          >
            <List size={17} />
            Lista
          </button>

          <button
            type="button"
            aria-pressed={viewMode === "calendar"}
            onClick={() => {
              changeView("calendar");
              selectCalendarDate(selectedCalendarDate);
            }}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
              viewMode === "calendar"
                ? "bg-[#1F5A43] text-white shadow-sm"
                : "text-neutral-600 hover:bg-neutral-100"
            }`}
          >
            <CalendarDays size={17} />
            Calendario
          </button>
        </div>
      </div>

      {viewMode === "calendar" && (
        <div className="mb-4">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#1F5A43]">
            Resumen del día
          </p>

          <h2 className="mt-1 text-xl font-bold text-neutral-900 first-letter:uppercase">
            {formatDate(selectedCalendarDate)}
          </h2>
        </div>
      )}
      {/* Dynamic appointment overview */}
      <section
        aria-label="Resumen de próximas citas"
        className={`mb-5 grid gap-3 ${
          isOwner ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-3"
        }`}
      >
        {/* Reservations */}
        <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm sm:p-5">
          <div className="mb-3 inline-flex rounded-xl bg-[#E4F0E8] p-2 text-[#1F5A43]">
            <CalendarDays size={20} />
          </div>

          <p className="text-xs font-medium text-neutral-500 sm:text-sm">
            Reservas
          </p>

          <p className="mt-1 text-2xl font-bold tracking-tight text-[#1F5A43] sm:text-3xl">
            {totalReservations}
          </p>
        </div>

        {/* Scheduled services */}
        <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm sm:p-5">
          <div className="mb-3 inline-flex rounded-xl bg-violet-50 p-2 text-violet-700">
            <Scissors size={20} />
          </div>

          <p className="text-xs font-medium text-neutral-500 sm:text-sm">
            Servicios
          </p>

          <p className="mt-1 text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">
            {totalServices}
          </p>
        </div>

        {/* Unique customers */}
        <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm sm:p-5">
          <div className="mb-3 inline-flex rounded-xl bg-blue-50 p-2 text-blue-700">
            <UsersRound size={20} />
          </div>

          <p className="text-xs font-medium text-neutral-500 sm:text-sm">
            Clientes únicos
          </p>

          <p className="mt-1 text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">
            {uniqueCustomers}
          </p>
        </div>

        {/* Owner-only projected revenue */}
        {isOwner && (
          <div className="min-w-0 rounded-2xl bg-[#1F5A43] p-3 text-white shadow-sm sm:p-5">
            <div className="mb-3 inline-flex rounded-xl bg-white/10 p-2 text-[#E8D29B]">
              <TrendingUp size={20} />
            </div>

            <p className="text-xs font-medium text-white/80 sm:text-sm">
              Ventas proyectadas
            </p>

            <p className="mt-1 break-words text-xl font-bold tracking-tight text-white sm:text-2xl">
              {formatCurrency(projectedRevenue)}
            </p>

            {pendingRevenue > 0 && (
              <p className="mt-1.5 text-xs font-medium text-[#E8D29B]">
                + {formatCurrency(pendingRevenue)} pendientes
              </p>
            )}
          </div>
        )}
      </section>

      {/* Search and quick date filters */}
      <section className="mb-6 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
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

        <div className="mt-4 flex flex-wrap gap-2">
          {dateOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => {
                setDateFilter(option.value);
                setStartDate("");
                setEndDate("");

                if (option.value === "tomorrow") {
                  selectCalendarDate(addTeffDays(today, 1));
                } else if (option.value !== "all") {
                  selectCalendarDate(today);
                }
              }}
              aria-pressed={dateFilter === option.value}
              className={`min-h-10 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                dateFilter === option.value
                  ? "bg-[#1F5A43] text-white"
                  : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        {/* Advanced filters */}
        <div className="mt-4 border-t border-neutral-100 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              aria-expanded={showFilters}
              className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#1F5A43]"
            >
              <SlidersHorizontal size={17} />
              Filtros avanzados
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-[#1F5A43] px-2 py-0.5 text-xs text-white">
                  {activeFilterCount}
                </span>
              )}
              <ChevronDown
                size={16}
                className={`transition-transform ${
                  showFilters ? "rotate-180" : ""
                }`}
              />
            </button>

            {(activeFilterCount > 0 || search || dateFilter !== "all") && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-neutral-600 hover:text-[#1F5A43]"
              >
                <RotateCcw size={15} />
                Limpiar filtros
              </button>
            )}
          </div>

          {showFilters && (
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {/* Technician */}
              <label className="min-w-0">
                <span className="mb-1.5 block text-sm font-medium text-neutral-700">
                  Técnica
                </span>

                <select
                  value={employeeFilter}
                  onChange={(event) => setEmployeeFilter(event.target.value)}
                  className="min-h-12 w-full rounded-xl border border-neutral-200 bg-white px-3 text-base text-neutral-900 outline-none focus:border-[#1F5A43]"
                >
                  <option value="">Todas las técnicas</option>

                  {availableEmployees.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}
                    </option>
                  ))}
                </select>
              </label>

              {/* Service category */}
              <label className="min-w-0">
                <span className="mb-1.5 block text-sm font-medium text-neutral-700">
                  Categoría
                </span>

                <select
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  className="min-h-12 w-full rounded-xl border border-neutral-200 bg-white px-3 text-base text-neutral-900 outline-none focus:border-[#1F5A43]"
                >
                  <option value="">Todas las categorías</option>

                  {STAFF_SERVICE_CATEGORIES.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.label}
                    </option>
                  ))}
                </select>
              </label>

              {/* Appointment status */}
              <label className="min-w-0 sm:col-span-2 lg:col-span-1">
                <span className="mb-1.5 block text-sm font-medium text-neutral-700">
                  Estado
                </span>

                <select
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                  className="min-h-12 w-full rounded-xl border border-neutral-200 bg-white px-3 text-base text-neutral-900 outline-none focus:border-[#1F5A43]"
                >
                  <option value="">Todos los estados</option>
                  <option value="REQUESTED">Pendiente</option>
                  <option value="BOOKED">Reservada</option>
                  <option value="CHECKED_IN">Cliente llegó</option>
                  <option value="IN_PROGRESS">En servicio</option>
                </select>
              </label>

              {/* Custom date range */}
              <label className="min-w-0">
                <span className="mb-1.5 block text-sm font-medium text-neutral-700">
                  Desde
                </span>

                <input
                  type="date"
                  min={today}
                  max={endDate || undefined}
                  value={startDate}
                  onChange={(event) => {
                    setStartDate(event.target.value);

                    if (event.target.value && event.target.value >= today) {
                      selectCalendarDate(event.target.value);
                    }
                    setDateFilter(
                      event.target.value || endDate ? "custom" : "all",
                    );
                  }}
                  className="min-h-12 w-full min-w-0 rounded-xl border border-neutral-200 bg-white px-3 text-base text-neutral-900 outline-none focus:border-[#1F5A43]"
                />
              </label>

              <label className="min-w-0">
                <span className="mb-1.5 block text-sm font-medium text-neutral-700">
                  Hasta
                </span>

                <input
                  type="date"
                  min={startDate || today}
                  value={endDate}
                  onChange={(event) => {
                    setEndDate(event.target.value);
                    setDateFilter(
                      event.target.value || startDate ? "custom" : "all",
                    );
                  }}
                  className="min-h-12 w-full min-w-0 rounded-xl border border-neutral-200 bg-white px-3 text-base text-neutral-900 outline-none focus:border-[#1F5A43]"
                />
              </label>

              {startDate && endDate && startDate > endDate && (
                <p className="text-sm text-red-700 sm:col-span-2">
                  La fecha inicial debe ser anterior o igual a la fecha final.
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Interactive monthly calendar */}
      {viewMode === "calendar" && (
        <div className="mb-6">
          <UpcomingCalendar
            today={today}
            selectedDate={selectedCalendarDate}
            reservationCounts={calendarReservationCounts}
            onSelectDate={handleCalendarSelection}
          />
        </div>
      )}

      {/* Expand and collapse matching appointment dates */}
      {visibleDates.length > 1 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-neutral-500">
            {visibleDates.length} días con citas
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={expandAllDates}
              disabled={allExpanded}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 text-sm font-semibold text-[#1F5A43] transition-colors hover:bg-emerald-50 disabled:cursor-default disabled:opacity-40"
            >
              <ChevronsDown size={17} />
              Expandir todo
            </button>

            <button
              type="button"
              onClick={collapseAllDates}
              disabled={allCollapsed}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 text-sm font-semibold text-[#1F5A43] transition-colors hover:bg-emerald-50 disabled:cursor-default disabled:opacity-40"
            >
              <ChevronsUp size={17} />
              Contraer todo
            </button>
          </div>
        </div>
      )}

      {filteredAppointments.length === 0 ? (
        <div className="rounded-2xl border border-neutral-200 bg-white p-8 text-center shadow-sm">
          <p className="font-semibold text-neutral-900">
            {viewMode === "calendar"
              ? "No hay reservas visibles para este día"
              : upcomingAppointments.length === 0
                ? "No hay próximas citas"
                : "No se encontraron reservas"}
          </p>

          <p className="mt-2 text-sm text-neutral-500">
            {viewMode === "calendar"
              ? "Selecciona otra fecha en el calendario o revisa los filtros."
              : upcomingAppointments.length === 0
                ? "Las nuevas reservas aparecerán aquí."
                : "Intenta cambiar la búsqueda o los filtros."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {Object.entries(appointmentsByDate).map(
            ([date, dateAppointments]) => {
              const reservations = groupReservations(dateAppointments);

              const isToday = date === today;
              const isTomorrow = date === addTeffDays(today, 1);
              const isCollapsed = collapsedDates.includes(date);

              return (
                <section key={date}>
                  {/* Collapsible daily reservation summary */}
                  <h2 className="sticky top-0 z-10 bg-neutral-100 py-2">
                    <button
                      type="button"
                      onClick={() => toggleDate(date)}
                      aria-expanded={!isCollapsed}
                      aria-controls={`appointments-${date}`}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-left shadow-sm transition-colors hover:bg-neutral-50"
                    >
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="block text-base font-bold text-[#1F5A43] first-letter:uppercase sm:text-lg">
                            {formatDate(date)}
                          </span>

                          {isToday && (
                            <span className="rounded-full bg-[#1F5A43] px-2.5 py-1 text-xs font-semibold text-white">
                              Hoy
                            </span>
                          )}

                          {isTomorrow && (
                            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#1F5A43]">
                              Mañana
                            </span>
                          )}
                        </span>

                        <span className="mt-1 block text-sm font-normal text-neutral-500">
                          {reservations.length}{" "}
                          {reservations.length === 1 ? "reserva" : "reservas"}
                          {" · "}
                          {dateAppointments.length}{" "}
                          {dateAppointments.length === 1
                            ? "servicio"
                            : "servicios"}
                        </span>
                      </span>

                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E4F0E8] text-[#1F5A43]">
                        <ChevronDown
                          size={19}
                          className={`transition-transform duration-200 ${
                            isCollapsed ? "-rotate-90" : ""
                          }`}
                        />
                      </span>
                    </button>
                  </h2>

                  <div
                    id={`appointments-${date}`}
                    hidden={isCollapsed}
                    className="mt-1 space-y-3"
                  >
                    {reservations.map((reservation) => {
                      const first = reservation[0];

                      const completeReservation =
                        first.bookingId !== null
                          ? appointments
                              .filter(
                                (item) => item.bookingId === first.bookingId,
                              )
                              .sort(
                                (a, b) =>
                                  a.startTime.localeCompare(b.startTime) ||
                                  a.id - b.id,
                              )
                          : [];

                      const canCancelReservation =
                        completeReservation.length > 0 &&
                        completeReservation.every(
                          (item) =>
                            ["BOOKED", "REQUESTED"].includes(item.status) &&
                            item.saleAppointments.length === 0 &&
                            item.date.slice(0, 10) === first.date.slice(0, 10),
                        );

                      const canRescheduleReservation =
                        completeReservation.length > 1 &&
                        completeReservation.every(
                          (item) =>
                            ["BOOKED", "REQUESTED"].includes(item.status) &&
                            item.saleAppointments.length === 0 &&
                            item.date.slice(0, 10) === first.date.slice(0, 10),
                        );

                      const completedVisits =
                        customerVisitCounts.get(first.customer.id) ?? 0;

                      const customerBadge = getCustomerBadge(completedVisits);

                      // Prepare the international WhatsApp number.
                      const whatsappPhone =
                        normalizePhoneNumber(
                          first.customer.phone ?? "",
                        )?.replace(/\D/g, "") ?? null;

                      const total = reservation.reduce(
                        (sum, appointment) =>
                          sum + getAppointmentTotal(appointment),
                        0,
                      );

                      return (
                        <article
                          key={first.id}
                          className="overflow-hidden rounded-2xl border border-neutral-200 border-l-4 border-l-[#1F5A43] bg-white shadow-sm"
                        >
                          {/* Customer information */}
                          <div className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  href={`/staff/customers/${first.customer.id}`}
                                  className="break-words text-base font-bold text-neutral-900 hover:text-[#1F5A43] hover:underline"
                                >
                                  {first.customer.name}
                                </Link>

                                <span
                                  title={`${completedVisits} visitas completadas`}
                                  className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${customerBadge.color}`}
                                >
                                  {customerBadge.label}
                                </span>

                                {first.isRewardsMember && (
                                  <span
                                    title="Miembro activo de TEFF Rewards"
                                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1F5A43] px-2.5 py-1 text-xs font-semibold text-[#E8D39A]"
                                  >
                                    <Award
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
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
                                      <MessageCircleMore
                                        size={19}
                                        strokeWidth={2}
                                      />
                                    </a>
                                  )}
                                </div>
                              )}
                              {first.hasDesignPhoto &&
                                first.bookingId !== null && (
                                  <div className="mt-2">
                                    <BookingDesignPhotoViewer
                                      bookingId={first.bookingId}
                                    />
                                  </div>
                                )}
                            </div>

                            {first.bookingId !== null && (
                              <span className="shrink-0 rounded-lg bg-neutral-100 px-2.5 py-1 text-xs font-semibold text-neutral-600">
                                #{first.bookingId}
                              </span>
                            )}
                          </div>

                          {/* Individual services */}
                          <div className="divide-y divide-neutral-100 border-t border-neutral-100">
                            {reservation.map((appointment) => {
                              const status = getStatusStyle(appointment.status);

                              const qualifiedEmployees = employees.filter(
                                (employee) =>
                                  appointment.appointmentServices.every(
                                    ({ service }) =>
                                      employee.employeeServices.some(
                                        (item) => item.serviceId === service.id,
                                      ),
                                  ),
                              );

                              const employeeOptions = qualifiedEmployees.some(
                                (employee) =>
                                  employee.id === appointment.employeeId,
                              )
                                ? qualifiedEmployees
                                : [appointment.employee, ...qualifiedEmployees];

                              const canManageAppointment =
                                appointment.saleAppointments.length === 0 &&
                                ["REQUESTED", "BOOKED", "CHECKED_IN"].includes(
                                  appointment.status,
                                );

                              return (
                                <div
                                  key={appointment.id}
                                  className="grid grid-cols-[72px_minmax(0,1fr)_auto] gap-2 px-4 py-3 sm:grid-cols-[100px_minmax(0,1fr)_auto] sm:gap-4 sm:px-5"
                                >
                                  {/* Time and duration */}
                                  <div>
                                    <p className="whitespace-nowrap text-sm font-bold text-[#1F5A43]">
                                      {formatTime(appointment.startTime)}
                                    </p>

                                    <p className="mt-1 text-xs text-neutral-500">
                                      {appointment.duration} min
                                    </p>
                                  </div>

                                  {/* Services and assigned technician */}
                                  <div className="min-w-0">
                                    {appointment.appointmentServices.map(
                                      (item, index) => {
                                        const category =
                                          getStaffServiceCategory(
                                            item.service.category,
                                          );

                                        return (
                                          <div
                                            key={`${item.service.id}-${index}`}
                                            className="mb-1"
                                          >
                                            {category && (
                                              <span
                                                className={`mb-1 inline-flex max-w-full items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${category.badgeColor}`}
                                              >
                                                <span aria-hidden="true">
                                                  {category.emoji}
                                                </span>

                                                {category.label}
                                              </span>
                                            )}

                                            <p className="break-words text-sm font-semibold text-neutral-900">
                                              {item.service.nameEs}
                                            </p>
                                          </div>
                                        );
                                      },
                                    )}

                                    {appointment.appointmentAddons.map(
                                      (item, index) => (
                                        <p
                                          key={`${item.addon.id}-${index}`}
                                          className="mt-0.5 text-xs text-neutral-500"
                                        >
                                          + {item.addon.nameEs}
                                        </p>
                                      ),
                                    )}

                                    <p className="mt-1 text-sm text-neutral-600">
                                      {appointment.employee.name}
                                    </p>

                                    <span
                                      className={`mt-1.5 inline-flex rounded-full px-2 py-1 text-xs font-semibold ${status.color}`}
                                    >
                                      {status.label}
                                    </span>
                                  </div>

                                  {/* Scheduled service value */}
                                  <p className="whitespace-nowrap text-right text-sm font-semibold text-neutral-900">
                                    {formatCurrency(
                                      getAppointmentTotal(appointment),
                                    )}
                                  </p>

                                  {/* Appointment management */}
                                  {canManageAppointment && (
                                    <div className="col-span-full min-w-0">
                                      <AppointmentManagementControls
                                        userRole={
                                          isOwner ? "OWNER" : "RECEPTIONIST"
                                        }
                                        appointment={appointment}
                                        employees={employeeOptions}
                                        reassigningAppointmentId={
                                          reassigningAppointmentId
                                        }
                                        reschedulingAppointmentId={
                                          reschedulingAppointmentId
                                        }
                                        onReassignEmployee={reassignEmployee}
                                        onRescheduleAppointment={
                                          rescheduleAppointment
                                        }
                                        hasLinkedSale={
                                          appointment.saleAppointments.length >
                                          0
                                        }
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Reschedule every service in the reservation */}
                          {canRescheduleReservation &&
                            first.bookingId !== null && (
                              <ReservationRescheduleEditor
                                key={completeReservation
                                  .map(
                                    (item) =>
                                      `${item.id}-${item.date}-${item.startTime}-${item.employeeId}`,
                                  )
                                  .join("|")}
                                bookingId={first.bookingId}
                                services={completeReservation}
                                onSaved={loadAppointments}
                              />
                            )}

                          {/* Cancel the entire reservation with confirmation */}
                          {canCancelReservation && first.bookingId !== null && (
                            <ReservationCancellation
                              key={`cancel-${completeReservation
                                .map(
                                  (item) =>
                                    `${item.id}-${item.date}-${item.startTime}-${item.employeeId}-${item.status}-${item.duration}`,
                                )
                                .join("|")}`}
                              bookingId={first.bookingId}
                              services={completeReservation}
                              onCancelled={loadAppointments}
                            />
                          )}

                          {/* Combined reservation value */}
                          {reservation.length > 1 && (
                            <div className="flex items-center justify-between gap-3 border-t border-neutral-100 bg-[#F4F8F5] px-4 py-3 sm:px-5">
                              <span className="text-sm font-medium text-neutral-600">
                                Total estimado
                              </span>

                              <span className="text-base font-bold text-[#1F5A43]">
                                {formatCurrency(total)}
                              </span>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            },
          )}
        </div>
      )}
    </div>
  );
}
