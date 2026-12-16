"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Goals from "./Goals";
import {
  CalendarPlus,
  CalendarDays,
  Users,
  Wallet,
  ArrowUpRight,
  Clock3,
  Bell,
  Activity,
} from "lucide-react";
import { getTeffCurrentMinutes, getTeffToday } from "@/lib/datetime";
import {
  countReceptionBookings,
  groupReceptionBookings,
} from "@/lib/receptionist/group-bookings";

type Appointment = {
  id: number;
  bookingId: number | null;
  date: string;
  startTime: string;
  status: string;
  createdAt: string;
  customer: { id: number; name: string };
  appointmentServices: { service: { nameEs: string } }[];
};
function formatTime(time: string) {
  const [hours, minutes] = time.split(":").map(Number);

  const period = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 || 12;

  return `${displayHour}:${minutes.toString().padStart(2, "0")} ${period}`;
}

function formatCOP(value: number) {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(value);
}

// Convert the VAPID public key into the format required by PushManager.
function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);

  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");

  const rawData = window.atob(base64);

  return Uint8Array.from(
    [...rawData].map((character) => character.charCodeAt(0)),
  );
}

type BookingNotification = {
  bookingId: number;
  customerName: string;
  date: string;
  createdAt: string;
  startTime: string | null;
  serviceNames: string[];
  isRead: boolean;
  readAt: string | null;
};

export default function ReceptionistPageClient({
  owner,
  name,
}: {
  owner: boolean;
  name: string;
}) {
  const [todaysSalesTotal, setTotal] = useState(0);
  const [minutes, tick] = useState(getTeffCurrentMinutes);
  const loading = useRef(false);
  const router = useRouter();
  const today = getTeffToday();

  const [activeTab, setActiveTab] = useState<"resumen" | "goals">("resumen");

  // Unread online reservations for the authenticated staff member.
  const [unreadBookingCount, setUnreadBookingCount] = useState<number | null>(
    null,
  );

  const [isClearingNotifications, setIsClearingNotifications] = useState(false);

  const [bookingNotifications, setBookingNotifications] = useState<
    BookingNotification[]
  >([]);

  // Pagination for unread online reservations.
  const [nextNotificationCursor, setNextNotificationCursor] = useState<
    string | null
  >(null);

  const [isLoadingMoreNotifications, setIsLoadingMoreNotifications] =
    useState(false);

  const [loadMoreNotificationsError, setLoadMoreNotificationsError] =
    useState("");

  const [reviewingBookingId, setReviewingBookingId] = useState<number | null>(
    null,
  );

  const [notificationActionError, setNotificationActionError] = useState("");

  // Prevent stale notification responses from overwriting newer data.
  const notificationGenerationRef = useRef(0);

  const notificationRefreshControllerRef = useRef<AbortController | null>(null);

  const notificationPageControllerRef = useRef<AbortController | null>(null);

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  // Web Push support for the salon iPad and other staff devices
  const [pushSupported, setPushSupported] = useState(false);

  const [notificationPermission, setNotificationPermission] =
    useState<NotificationPermission>("default");

  const [serviceWorkerReady, setServiceWorkerReady] = useState(false);

  const [isEnablingPush, setIsEnablingPush] = useState(false);

  const [pushEnabled, setPushEnabled] = useState(false);

  const [pushError, setPushError] = useState("");

  // Register TEFF's service worker and detect Web Push support
  // Permission is NOT requested here; staff must explicitly enable it
  useEffect(() => {
    const supportsPush =
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;

    if (!supportsPush) {
      return;
    }

    async function registerServiceWorker() {
      try {
        await navigator.serviceWorker.register("/sw.js");

        const registration = await navigator.serviceWorker.ready;

        setPushSupported(true);
        setNotificationPermission(Notification.permission);

        setServiceWorkerReady(true);

        const existingSubscription =
          await registration.pushManager.getSubscription();

        setPushEnabled(
          existingSubscription !== null &&
            Notification.permission === "granted",
        );
      } catch (error) {
        console.error("Failed to register TEFF service worker:", error);
        setPushSupported(true);
        setNotificationPermission(Notification.permission);
        setServiceWorkerReady(false);
      }
    }

    registerServiceWorker();
  }, []);

  // Load the current appointment data for Reception.
  const loadAppointments = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const res = await fetch("/api/receptionist/day", { cache: "no-store" });
      if (!res.ok) throw Error();
      const data = await res.json();
      setAppointments(data.appointments);
      setTotal(data.sales);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      loading.current = false;
      setIsLoading(false);
    }
  }, []);
  useEffect(() => {
    if (activeTab !== "resumen") return;

    let refreshTimer: ReturnType<typeof setTimeout> | undefined;

    function scheduleRefresh() {
      clearTimeout(refreshTimer);

      if (document.hidden) return;

      refreshTimer = setTimeout(() => {
        if (!document.hidden) {
          tick(getTeffCurrentMinutes());
          void loadAppointments();
        }
      }, 150);
    }

    const timer = setInterval(scheduleRefresh, 60_000);

    window.addEventListener("focus", scheduleRefresh);
    document.addEventListener("visibilitychange", scheduleRefresh);

    scheduleRefresh();

    return () => {
      clearInterval(timer);
      clearTimeout(refreshTimer);

      window.removeEventListener("focus", scheduleRefresh);
      document.removeEventListener("visibilitychange", scheduleRefresh);
    };
  }, [loadAppointments, activeTab]);
  // Fetch the current staff member's unread reservations.
  const refreshBookingNotifications = useCallback(async () => {
    const generation = ++notificationGenerationRef.current;

    // Cancel previous refresh and pagination requests.
    notificationRefreshControllerRef.current?.abort();
    notificationPageControllerRef.current?.abort();

    const controller = new AbortController();
    notificationRefreshControllerRef.current = controller;

    try {
      const response = await fetch("/api/booking-notifications", {
        signal: controller.signal,
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error("No se pudieron cargar las notificaciones");
      }

      const data: unknown = await response.json();

      if (
        typeof data !== "object" ||
        data === null ||
        !("unreadCount" in data) ||
        !Number.isSafeInteger(data.unreadCount) ||
        (data.unreadCount as number) < 0 ||
        !("notifications" in data) ||
        !Array.isArray(data.notifications) ||
        !("nextCursor" in data) ||
        !(data.nextCursor === null || typeof data.nextCursor === "string")
      ) {
        throw new Error("Respuesta de notificaciones inválida");
      }

      // Only the latest request may update the dashboard.
      if (
        controller.signal.aborted ||
        generation !== notificationGenerationRef.current
      ) {
        return;
      }

      setUnreadBookingCount(data.unreadCount as number);
      setBookingNotifications(data.notifications as BookingNotification[]);
      setNextNotificationCursor(data.nextCursor);
      setLoadMoreNotificationsError("");
    } catch (error) {
      if (!controller.signal.aborted) {
        console.error("Error al actualizar notificaciones:", error);
      }
    } finally {
      if (notificationRefreshControllerRef.current === controller) {
        notificationRefreshControllerRef.current = null;
      }
    }
  }, []);

  // Cancel notification requests when leaving the dashboard.
  const cancelNotificationRequests = useCallback(() => {
    notificationGenerationRef.current += 1;
    notificationRefreshControllerRef.current?.abort();
    notificationPageControllerRef.current?.abort();
  }, []);

  // Coalesce focus and visibility events into a single refresh.
  useEffect(() => {
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;

    function scheduleRefresh() {
      clearTimeout(refreshTimer);

      if (document.hidden) return;

      refreshTimer = setTimeout(() => {
        if (!document.hidden) {
          void refreshBookingNotifications();
        }
      }, 150);
    }

    scheduleRefresh();

    window.addEventListener("focus", scheduleRefresh);
    document.addEventListener("visibilitychange", scheduleRefresh);

    return () => {
      clearTimeout(refreshTimer);
      cancelNotificationRequests();

      window.removeEventListener("focus", scheduleRefresh);
      document.removeEventListener("visibilitychange", scheduleRefresh);
    };
  }, [refreshBookingNotifications, cancelNotificationRequests]);

  const todaysAppointments = appointments
    .filter((appointment) => appointment.date.slice(0, 10) === today)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  const todaysAppointmentCount = countReceptionBookings(
    todaysAppointments.filter(
      (appointment) => !["CANCELLED", "NO_SHOW"].includes(appointment.status),
    ),
  );

  const todaysCompletedCustomers = new Set(
    todaysAppointments
      .filter((appointment) => appointment.status === "COMPLETED")
      .map((appointment) => appointment.customer.id),
  ).size;

  const groups = groupReceptionBookings(
    todaysAppointments.filter((a) => a.status !== "COMPLETED"),
  );
  const active = groups.filter((g) =>
    g.appointments.some((a) =>
      ["IN_PROGRESS", "CHECKED_IN"].includes(a.status),
    ),
  );
  const pending = groups.filter((g) =>
    g.appointments.some((a) => a.status === "REQUESTED"),
  );
  const waiting = groups.filter(
    (g) =>
      g.appointments.some((a) => a.status === "CHECKED_IN") &&
      !g.appointments.some((a) => a.status === "IN_PROGRESS"),
  );
  function delta(a: Appointment) {
    const [h, m] = a.startTime.split(":").map(Number);
    return h * 60 + m - minutes;
  }
  const booked = groups.filter(
    (g) => !active.includes(g) && g.appointments[0].status === "BOOKED",
  );
  const late = booked.filter((g) => delta(g.appointments[0]) < 0);
  const next = booked.filter((g) => delta(g.appointments[0]) >= 0).slice(0, 3);
  function agenda(a: Appointment) {
    return a.bookingId
      ? "/staff?date=" + today + "&bookingId=" + a.bookingId
      : "/staff?status=" + a.status;
  }
  async function enablePushNotifications() {
    setPushError("");

    if (!pushSupported || !serviceWorkerReady) {
      setPushError(
        "Las notificaciones todavía no están disponibles en este dispositivo.",
      );
      return;
    }

    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

    if (!publicKey) {
      setPushError("La configuración de notificaciones no está disponible.");
      return;
    }

    try {
      setIsEnablingPush(true);

      // iPadOS requires this permission request to happen
      // directly after a user action.
      const permission = await Notification.requestPermission();

      setNotificationPermission(permission);

      if (permission !== "granted") {
        setPushError("No se otorgó permiso para mostrar notificaciones.");
        return;
      }

      const registration = await navigator.serviceWorker.ready;

      // Reuse the device's existing subscription when possible.
      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }

      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(subscription.toJSON()),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "No se pudo guardar la suscripción.");
      }

      setPushEnabled(true);
      setPushError("");
    } catch (error) {
      console.error("Failed to enable TEFF push notifications:", error);

      setPushError(
        error instanceof Error
          ? error.message
          : "No se pudieron activar las notificaciones.",
      );
    } finally {
      setIsEnablingPush(false);
    }
  }

  // Recent customer bookings, grouped by booking ID.
  // Exclude legacy standalone appointments.
  const recentBookings = groupReceptionBookings(
    appointments.filter((appointment) => appointment.bookingId !== null),
  )
    .map((group) => {
      const createdAt = Math.min(
        ...group.appointments.map((appointment) =>
          new Date(appointment.createdAt).getTime(),
        ),
      );

      const firstAppointment = [...group.appointments].sort((a, b) =>
        a.startTime.localeCompare(b.startTime),
      )[0];

      const serviceNames = [
        ...new Set(
          group.appointments.flatMap((appointment) =>
            appointment.appointmentServices.map((item) => item.service.nameEs),
          ),
        ),
      ];

      return {
        ...group,
        createdAt,
        date: firstAppointment.date.slice(0, 10),
        startTime: firstAppointment.startTime,
        serviceNames,
      };
    })
    .filter((group) => Number.isFinite(group.createdAt))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 3);

  async function loadMoreBookingNotifications() {
    if (
      !nextNotificationCursor ||
      isLoadingMoreNotifications ||
      reviewingBookingId !== null ||
      notificationPageControllerRef.current !== null
    ) {
      return;
    }

    const generation = notificationGenerationRef.current;
    const cursor = nextNotificationCursor;
    const controller = new AbortController();

    notificationPageControllerRef.current = controller;

    setIsLoadingMoreNotifications(true);
    setLoadMoreNotificationsError("");

    try {
      const response = await fetch(
        `/api/booking-notifications?cursor=${encodeURIComponent(cursor)}`,
        {
          signal: controller.signal,
          cache: "no-store",
        },
      );

      if (!response.ok) {
        throw new Error("Unable to load more notifications");
      }

      const data: unknown = await response.json();

      if (
        typeof data !== "object" ||
        data === null ||
        !("notifications" in data) ||
        !Array.isArray(data.notifications) ||
        !("nextCursor" in data) ||
        !(data.nextCursor === null || typeof data.nextCursor === "string") ||
        !("unreadCount" in data) ||
        !Number.isSafeInteger(data.unreadCount) ||
        (data.unreadCount as number) < 0
      ) {
        throw new Error("Invalid notification response");
      }

      // Ignore requests cancelled by a newer refresh.
      if (
        controller.signal.aborted ||
        generation !== notificationGenerationRef.current
      ) {
        return;
      }

      const additionalNotifications =
        data.notifications as BookingNotification[];

      // Append without duplicating existing bookings.
      setBookingNotifications((current) => {
        const existingIds = new Set(current.map((item) => item.bookingId));

        return [
          ...current,
          ...additionalNotifications.filter(
            (item) => !existingIds.has(item.bookingId),
          ),
        ];
      });

      setNextNotificationCursor(data.nextCursor);
      setUnreadBookingCount(data.unreadCount as number);
    } catch (error) {
      if (!controller.signal.aborted) {
        console.error(error);

        setLoadMoreNotificationsError(
          "No se pudieron cargar más reservas. Intenta nuevamente.",
        );
      }
    } finally {
      if (notificationPageControllerRef.current === controller) {
        notificationPageControllerRef.current = null;
        setIsLoadingMoreNotifications(false);
      }
    }
  }

  async function dismissBookingNotifications(bookingId?: number) {
    if (reviewingBookingId !== null || isClearingNotifications) {
      return;
    }

    setIsClearingNotifications(true);
    setNotificationActionError("");

    try {
      const response = await fetch("/api/booking-notifications", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          bookingId === undefined ? { clearAll: true } : { bookingId },
        ),
      });

      if (!response.ok) {
        throw new Error("No se pudieron limpiar las notificaciones.");
      }

      await refreshBookingNotifications();
    } catch (error) {
      console.error(error);
      setNotificationActionError(
        "No se pudieron limpiar las notificaciones. Intenta nuevamente.",
      );
    } finally {
      setIsClearingNotifications(false);
    }
  }

  async function reviewBookingNotification(notification: BookingNotification) {
    if (reviewingBookingId !== null) return;

    setReviewingBookingId(notification.bookingId);
    setNotificationActionError("");

    try {
      const check = await fetch(
        "/api/receptionist/day?booking=" + notification.bookingId,
      );
      if (!check.ok) throw Error();
      const { date } = await check.json();
      if (!date) {
        setNotificationActionError("Esta reserva ya no está disponible.");
        return;
      }

      const response = await fetch("/api/booking-notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          bookingId: notification.bookingId,
        }),
      });

      if (!response.ok) {
        throw new Error("No se pudo marcar la reserva como leída.");
      }

      // Update the local notification display only
      // after the server confirms the read receipt.
      setBookingNotifications((current) =>
        current.map((item) =>
          item.bookingId === notification.bookingId
            ? { ...item, isRead: true }
            : item,
        ),
      );

      // Retrieve the authoritative unread count from Neon.
      // Also refresh the notification list and pagination cursor.
      await refreshBookingNotifications();

      // Open the reservation in the main Staff Agenda.
      // The booking was already marked as read successfully.
      const params = new URLSearchParams({
        date,
        bookingId: String(notification.bookingId),
      });

      router.push(`/staff?${params.toString()}`);
    } catch (error) {
      console.error(error);

      setNotificationActionError(
        "No se pudo revisar la reserva. Intenta nuevamente.",
      );
    } finally {
      setReviewingBookingId(null);
    }
  }

  if (isLoading && activeTab === "resumen") {
    return (
      <div className="mt-8 rounded-xl bg-white p-5 shadow-sm">
        <p className="font-semibold text-black">Cargando citas...</p>

        <p className="mt-1 text-sm text-neutral-500">
          Estamos actualizando la información de recepción.
        </p>
      </div>
    );
  }

  if (loadError && activeTab === "resumen") {
    return (
      <div className="mt-8 rounded-xl bg-white p-5 shadow-sm">
        <p className="font-semibold text-red-700">
          No se pudieron cargar las citas.
        </p>

        <p className="mt-1 text-sm text-neutral-500">
          Verifica la conexión e intenta nuevamente.
        </p>

        <button
          type="button"
          onClick={() => {
            setIsLoading(true);
            void loadAppointments();
          }}
          className="mt-4 rounded-lg bg-black px-4 py-3 text-sm font-semibold text-white"
        >
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <div className="mt-6 text-neutral-900">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[.18em] font-bold text-[#1f5a43]">
            TEFF · Recepción
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight">
            {minutes < 720
              ? "Buenos días"
              : minutes < 1080
                ? "Buenas tardes"
                : "Buenas noches"}
            {name && ", " + name}
          </h1>
          <p className="text-sm text-neutral-600">
            {new Date(today + "T12:00:00Z").toLocaleDateString("es-CO", {
              dateStyle: "full",
              timeZone: "America/Bogota",
            })}
          </p>
        </div>
        {activeTab === "resumen" && (
          <Link
            className="inline-flex gap-2 rounded-xl px-4 py-3 bg-[#1f5a43] text-sm font-bold text-white"
            href="/staff?newBooking=true"
          >
            <CalendarPlus size={18} />
            Nueva cita
          </Link>
        )}
      </div>
      {/* Receptionist dashboard navigation */}
      <div
        role="tablist"
        aria-label="Secciones de recepción"
        className="grid grid-cols-2 gap-2 rounded-xl bg-white p-2 shadow-sm"
      >
        {(
          [
            ["resumen", "Resumen"],
            ["goals", "Metas del equipo"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`tab-${value}`}
            aria-selected={activeTab === value}
            aria-controls={`panel-${value}`}
            onClick={() => setActiveTab(value)}
            className={`rounded-lg px-2 py-3 text-sm font-semibold transition-colors sm:text-base ${
              activeTab === value
                ? "bg-[#1F5A43] text-white"
                : "text-neutral-600 hover:bg-neutral-100"
            }`}
          >
            <span className="flex items-center justify-center gap-2">
              {label}

              {value === "resumen" &&
                unreadBookingCount !== null &&
                unreadBookingCount > 0 && (
                  <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
                    {unreadBookingCount > 99 ? "99+" : unreadBookingCount}
                  </span>
                )}
            </span>
          </button>
        ))}
      </div>

      {activeTab === "resumen" && (
        <section
          id="panel-resumen"
          role="tabpanel"
          aria-labelledby="tab-resumen"
          className="mt-6"
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {(
              [
                ["Citas de hoy", todaysAppointmentCount, "/staff"],
                [
                  "Clientes atendidos",
                  todaysCompletedCustomers,
                  "/staff?status=COMPLETED",
                ],
                ["En salón", active.length, "/staff?status=ACTIVE"],
                ["Por confirmar", pending.length, "/staff?status=REQUESTED"],
                ["Ventas de hoy", formatCOP(todaysSalesTotal), "/sales"],
              ] as const
            ).map(([label, value, href], i) => (
              <Link
                key={label}
                href={href}
                className={
                  "rounded-2xl p-4 shadow-sm hover:ring-2 hover:ring-emerald-600 " +
                  (i === 4
                    ? "col-span-2 sm:col-span-1 bg-[#174d3b] text-white"
                    : "bg-white text-[#174d3b]")
                }
              >
                <div className="flex justify-between gap-1 text-sm">
                  {label}
                  <ArrowUpRight size={16} className="shrink-0" />
                </div>
                <div className="font-bold mt-2 text-xl [overflow-wrap:anywhere]">
                  {value}
                </div>
              </Link>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 my-4">
            {(
              [
                ["Agenda", "/staff", CalendarDays],
                ["Clientes", "/staff/customers", Users],
                ["Cobro grupal", "/staff/checkout/group?date=" + today, Wallet],
              ] as const
            ).map(([label, href, Icon]) => (
              <Link
                key={href}
                href={href}
                className="flex flex-col sm:flex-row items-center justify-center gap-2 bg-white border border-neutral-200 py-3 rounded-xl text-xs sm:text-sm font-bold text-[#1f5a43]"
              >
                <Icon size={17} />
                {label}
              </Link>
            ))}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <section className="p-4 bg-white rounded-2xl shadow-sm">
              <h2 className="flex items-center gap-2 font-bold mb-2">
                <Clock3 size={18} /> Próximas citas de hoy
              </h2>
              {!next.length && (
                <p className="text-sm text-neutral-500">
                  No quedan llegadas confirmadas.
                </p>
              )}
              {next.map((g) => {
                const a = g.appointments[0];
                return (
                  <Link
                    key={g.groupKey}
                    href={agenda(a)}
                    className="flex justify-between items-center border-t border-neutral-100 gap-3 py-3 text-sm"
                  >
                    <div>
                      <b className="text-[#1f5a43]">
                        {formatTime(a.startTime)}
                      </b>{" "}
                      · {g.customer.name}
                      <div className="text-neutral-600">
                        {g.appointments
                          .flatMap((x) =>
                            x.appointmentServices.map((i) => i.service.nameEs),
                          )
                          .join(" · ")}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-emerald-50 px-2 py-1 font-bold text-[#1f5a43]">
                      {delta(a) ? "En " + delta(a) + " min" : "Ahora"}
                    </span>
                  </Link>
                );
              })}
            </section>
            <section className="rounded-2xl bg-white shadow-sm p-4">
              <h2 className="font-bold flex items-center gap-2 mb-2">
                <Activity size={18} />
                Atención requerida
              </h2>
              {!pending.length && !waiting.length && !late.length && (
                <p className="text-sm text-neutral-500">Todo al día.</p>
              )}
              {(
                [
                  ["Por confirmar", pending],
                  ["En espera", waiting],
                  ["Sin registrar llegada", late],
                ] as const
              ).map(
                ([label, list]) =>
                  list.length > 0 && (
                    <div
                      key={label}
                      className="border-t border-neutral-100 py-2 text-sm"
                    >
                      <p className="text-amber-800 font-bold">
                        {label} · {list.length}
                      </p>
                      <div className="max-h-32 overflow-auto">
                        {list.map((g) => (
                          <Link
                            key={g.groupKey}
                            className="flex justify-between items-center py-3"
                            href={agenda(
                              g.appointments.find(
                                (a) =>
                                  a.status ===
                                  (label === "Por confirmar"
                                    ? "REQUESTED"
                                    : label === "En espera"
                                      ? "CHECKED_IN"
                                      : "BOOKED"),
                              ) ?? g.appointments[0],
                            )}
                          >
                            {g.customer.name} ·{" "}
                            {formatTime(g.appointments[0].startTime)}
                            <ArrowUpRight size={16} />
                          </Link>
                        ))}
                      </div>
                    </div>
                  ),
              )}
            </section>
          </div>
          <details className="mt-4 bg-white p-4 rounded-2xl shadow-sm">
            <summary className="cursor-pointer font-bold">
              <Bell size={17} className="inline mx-1" /> Notificaciones ·{" "}
              {unreadBookingCount ?? "…"} sin leer
            </summary>
            {/* Web Push notification controls */}
            {pushSupported && (
              <div className="mb-6 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-bold text-black">🔔 Notificaciones</p>

                    <p className="mt-1 text-sm text-neutral-600">
                      {pushEnabled
                        ? "Este dispositivo recibirá alertas de nuevas reservas."
                        : notificationPermission === "denied"
                          ? "Las notificaciones están bloqueadas en este dispositivo."
                          : "Activa las alertas de nuevas reservas en este dispositivo."}
                    </p>
                  </div>

                  {pushEnabled ? (
                    <span className="inline-flex rounded-lg bg-green-100 px-4 py-2 text-sm font-semibold text-green-800">
                      ✓ Activadas
                    </span>
                  ) : (
                    notificationPermission !== "denied" && (
                      <button
                        type="button"
                        onClick={enablePushNotifications}
                        disabled={isEnablingPush || !serviceWorkerReady}
                        className="rounded-lg bg-black px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isEnablingPush
                          ? "Activando..."
                          : serviceWorkerReady
                            ? "Activar notificaciones"
                            : "Preparando..."}
                      </button>
                    )
                  )}
                </div>

                {pushError && (
                  <p className="mt-3 text-sm font-medium text-red-700">
                    {pushError}
                  </p>
                )}
              </div>
            )}

            {notificationActionError && (
              <p
                role="alert"
                className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"
              >
                {notificationActionError}
              </p>
            )}

            {/* Unread online reservations */}
            <div className="mt-6 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-bold text-black">
                  🔔 Reservas sin leer
                </h2>

                <button
                  type="button"
                  onClick={() => void dismissBookingNotifications()}
                  disabled={
                    isClearingNotifications ||
                    reviewingBookingId !== null ||
                    !unreadBookingCount
                  }
                  className="text-sm font-semibold text-[#1F5A43] disabled:opacity-40"
                >
                  Limpiar todas
                </button>

                <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-bold text-green-800">
                  {unreadBookingCount ?? 0} nuevas
                </span>
              </div>

              {bookingNotifications.filter(
                (notification) => !notification.isRead,
              ).length === 0 ? (
                <p className="rounded-lg bg-neutral-50 p-4 text-sm text-neutral-500">
                  {unreadBookingCount === null
                    ? "Cargando notificaciones..."
                    : unreadBookingCount > 0
                      ? "Hay reservas sin leer fuera de las más recientes."
                      : "No tienes reservas pendientes por revisar."}
                </p>
              ) : (
                <div className="space-y-3">
                  {bookingNotifications
                    .filter((notification) => !notification.isRead)
                    .map((notification) => (
                      <div
                        key={notification.bookingId}
                        className="rounded-lg border border-green-200 bg-green-50/40 p-3"
                      >
                        <p className="font-semibold text-black">
                          {notification.customerName}
                        </p>

                        <p className="mt-1 text-sm text-neutral-600">
                          {notification.serviceNames.slice(0, 2).join(", ")}
                        </p>

                        <p className="mt-1 text-xs text-neutral-500">
                          {notification.date}
                          {notification.startTime &&
                            ` · ${formatTime(notification.startTime)}`}
                        </p>

                        <button
                          type="button"
                          onClick={() =>
                            void reviewBookingNotification(notification)
                          }
                          disabled={reviewingBookingId !== null}
                          className="mt-3 rounded-lg bg-[#1F5A43] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#174632] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {reviewingBookingId === notification.bookingId
                            ? "Abriendo..."
                            : "Revisar reserva →"}
                        </button>

                        <button
                          type="button"
                          disabled={
                            isClearingNotifications ||
                            reviewingBookingId !== null
                          }
                          onClick={() =>
                            void dismissBookingNotifications(
                              notification.bookingId,
                            )
                          }
                          className="ml-2 rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Descartar
                        </button>
                      </div>
                    ))}
                </div>
              )}
              {nextNotificationCursor !== null && (
                <button
                  type="button"
                  onClick={() => void loadMoreBookingNotifications()}
                  disabled={
                    isLoadingMoreNotifications || reviewingBookingId !== null
                  }
                  className="mt-4 w-full rounded-lg border border-neutral-300 bg-white px-4 py-3 text-sm font-semibold text-black transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isLoadingMoreNotifications
                    ? "Cargando reservas..."
                    : "Cargar más reservas"}
                </button>
              )}

              {loadMoreNotificationsError && (
                <p role="alert" className="mt-3 text-sm text-red-700">
                  {loadMoreNotificationsError}
                </p>
              )}
            </div>
          </details>
          <details className="mt-3 rounded-2xl bg-white p-4 shadow-sm">
            <summary className="cursor-pointer font-bold">
              Actividad reciente · Últimas reservas
            </summary>
            {recentBookings.length === 0 ? (
              <p className="rounded-lg bg-neutral-50 p-4 text-sm text-neutral-500">
                No hay reservas recientes para mostrar.
              </p>
            ) : (
              <div className="space-y-3">
                {recentBookings.map((booking) => (
                  <button
                    key={booking.groupKey}
                    type="button"
                    onClick={() => {
                      const params = new URLSearchParams({
                        date: booking.date.slice(0, 10),
                      });

                      // Modern reservations have booking IDs.
                      // Older appointments can still be opened by date.
                      if (booking.groupKey.startsWith("booking-")) {
                        const bookingId = Number(
                          booking.groupKey.slice("booking-".length),
                        );

                        if (Number.isSafeInteger(bookingId) && bookingId > 0) {
                          params.set("bookingId", String(bookingId));
                        }
                      }

                      router.push(`/staff?${params.toString()}`);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-neutral-200 p-3 text-left transition-colors hover:bg-neutral-50"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-black">
                        {booking.customer.name}
                      </p>

                      <p className="mt-1 text-sm text-neutral-600">
                        {booking.serviceNames.slice(0, 2).join(", ")}
                        {booking.serviceNames.length > 2 &&
                          ` +${booking.serviceNames.length - 2} servicios más`}
                      </p>

                      <p className="mt-1 text-xs text-neutral-500">
                        {booking.date} · {formatTime(booking.startTime)}
                      </p>

                      <p className="mt-1 text-xs text-neutral-400">
                        Registrada:{" "}
                        {new Intl.DateTimeFormat("es-CO", {
                          day: "numeric",
                          month: "short",
                          hour: "numeric",
                          minute: "2-digit",
                          hour12: true,
                          timeZone: "America/Bogota",
                        }).format(new Date(booking.createdAt))}
                      </p>
                    </div>

                    <span className="shrink-0 text-sm font-semibold text-[#1F5A43]">
                      Ver →
                    </span>
                  </button>
                ))}
              </div>
            )}
          </details>
        </section>
      )}
      {activeTab === "goals" && (
        <section
          id="panel-goals"
          role="tabpanel"
          aria-labelledby="tab-goals"
          className="mt-5"
        >
          <Goals owner={owner} />
        </section>
      )}
    </div>
  );
}
