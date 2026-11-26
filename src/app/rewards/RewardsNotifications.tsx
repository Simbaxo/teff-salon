"use client";

import Link from "next/link";

import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useLanguage } from "@/context/LanguageContext";

type Notification = {
  id: number;
  type: string;

  title: string;
  message: string;
  actionUrl: string | null;

  createdAt: string;
  deliveredAt: string | null;
  readAt: string | null;
};

type Props = {
  onUnreadCountChange: (count: number) => void;
  onClose: () => void;
  unreadCount: number;
};

export default function RewardsNotifications({
  unreadCount,
  onUnreadCountChange,
  onClose,
}: Props) {
  const { language } = useLanguage();

  const es = language === "es";

  const [notifications, setNotifications] = useState<Notification[]>([]);

  const [nextCursor, setNextCursor] = useState<number | null>(null);

  const [loaded, setLoaded] = useState(false);

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState(false);

  const requestLock = useRef(false);

  function t(spanish: string, english: string) {
    return es ? spanish : english;
  }

  function formatDate(value: string) {
    return new Intl.DateTimeFormat(es ? "es-CO" : "en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "America/Bogota",
    }).format(new Date(value));
  }

  function actionPath(value: string | null) {
    if (value === "https://teffbeauty.com/book") {
      return "/book";
    }

    if (value === "https://teffbeauty.com/rewards") {
      return "/rewards";
    }

    return null;
  }

  function notificationIcon(type: string) {
    if (type === "WELCOME") return "💚";
    if (type === "STAMP_EARNED") return "✨";
    if (type === "REWARD_UNLOCKED") return "🎁";

    return "🕒";
  }

  async function perform(operation: () => Promise<void>) {
    if (requestLock.current) return;

    requestLock.current = true;

    setBusy(true);
    setError(false);

    try {
      await operation();
    } catch {
      setError(true);
    } finally {
      requestLock.current = false;
      setBusy(false);
    }
  }

  async function loadNotifications(cursor: number | null = null) {
    await perform(async () => {
      const url =
        cursor === null
          ? "/api/loyalty/notifications"
          : `/api/loyalty/notifications?beforeId=${cursor}`;

      const response = await fetch(url, {
        credentials: "same-origin",
        cache: "no-store",
      });

      const result = await response.json();

      if (
        !response.ok ||
        !result.success ||
        !Array.isArray(result.notifications) ||
        !Number.isSafeInteger(result.unreadCount) ||
        result.unreadCount < 0
      ) {
        throw new Error("NOTIFICATIONS_UNAVAILABLE");
      }

      const incoming = result.notifications as Notification[];

      setNotifications((previous) => {
        if (cursor === null) {
          return incoming;
        }

        const merged = new Map(previous.map((item) => [item.id, item]));

        for (const item of incoming) {
          merged.set(item.id, item);
        }

        return Array.from(merged.values()).sort((a, b) => b.id - a.id);
      });

      setNextCursor(result.nextCursor ?? null);

      onUnreadCountChange(result.unreadCount);

      setLoaded(true);
    });
  }

  async function markRead(notificationId?: number) {
    await perform(async () => {
      const response = await fetch("/api/loyalty/notifications", {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        credentials: "same-origin",
        cache: "no-store",

        body: JSON.stringify(
          notificationId === undefined
            ? {
                action: "MARK_ALL_READ",
              }
            : {
                action: "MARK_READ",
                notificationId,
              },
        ),
      });

      const result = await response.json();

      if (
        !response.ok ||
        !result.success ||
        !Number.isSafeInteger(result.unreadCount) ||
        result.unreadCount < 0 ||
        typeof result.readAt !== "string"
      ) {
        throw new Error("NOTIFICATION_UPDATE_FAILED");
      }

      setNotifications((previous) =>
        previous.map((item) => {
          if (item.readAt !== null) {
            return item;
          }

          if (notificationId !== undefined && item.id !== notificationId) {
            return item;
          }

          return {
            ...item,
            readAt: result.readAt,
          };
        }),
      );

      onUnreadCountChange(result.unreadCount);
    });
  }

  const loadInitialNotifications = useEffectEvent(() => {
    void loadNotifications();
  });

  useEffect(() => {
    loadInitialNotifications();
  }, []);

  const hasUnread = unreadCount > 0;

  return (
    <section
      id="rewards-notifications"
      aria-labelledby="rewards-notifications-heading"
      className="space-y-4 rounded-2xl border border-[#D6DDCF] bg-white p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id="rewards-notifications-heading"
          className="font-serif text-2xl text-[#254F3B]"
        >
          {t("Notificaciones", "Notifications")}
        </h2>

        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label={t("Cerrar notificaciones", "Close notifications")}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E8EDE3] text-xl text-[#254F3B] disabled:opacity-50"
        >
          ×
        </button>
      </div>

      {!loaded && (
        <div className="py-6 text-center">
          {error ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void loadNotifications()}
              className="min-h-11 rounded-xl border border-[#254F3B] px-4 py-3 text-sm font-medium text-[#254F3B] disabled:opacity-50"
            >
              {t("Volver a intentar", "Try again")}
            </button>
          ) : (
            <p role="status" className="text-sm text-[#254F3B]">
              {t(
                "Cargando tus notificaciones...",
                "Loading your notifications...",
              )}
            </p>
          )}
        </div>
      )}

      {loaded && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void loadNotifications()}
              className="min-h-11 text-xs font-medium text-[#254F3B] underline disabled:opacity-50"
            >
              {t("Actualizar", "Refresh")}
            </button>

            <button
              type="button"
              disabled={busy || !hasUnread}
              onClick={() => void markRead()}
              className="min-h-11 text-xs font-medium text-[#254F3B] underline disabled:opacity-40"
            >
              {t("Marcar todas como leídas", "Mark all as read")}
            </button>
          </div>

          {notifications.length === 0 && (
            <div className="rounded-xl bg-[#F7F6F0] p-6 text-center">
              <p className="text-2xl">💚</p>

              <p className="mt-2 text-sm text-neutral-600">
                {t(
                  "Aún no tienes notificaciones.",
                  "You don't have any notifications yet.",
                )}
              </p>
            </div>
          )}

          <div className="space-y-3">
            {notifications.map((item) => {
              const unread = item.readAt === null;

              const path = actionPath(item.actionUrl);

              return (
                <article
                  key={item.id}
                  className={`rounded-xl border p-4 ${
                    unread
                      ? "border-[#C5D2BF] bg-[#EDF1E8]"
                      : "border-[#E4E7E0] bg-white"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      aria-hidden="true"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E0E8DA] text-lg"
                    >
                      {notificationIcon(item.type)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3
                        lang="es"
                        className="break-words text-sm font-medium text-[#254F3B]"
                      >
                        {item.title}
                      </h3>

                      <p
                        lang="es"
                        className="mt-2 break-words text-sm leading-relaxed text-neutral-700"
                      >
                        {item.message}
                      </p>

                      <p className="mt-2 text-xs text-neutral-500">
                        {formatDate(item.deliveredAt ?? item.createdAt)}
                      </p>
                    </div>

                    {unread && (
                      <span
                        aria-label={t("Sin leer", "Unread")}
                        className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[#254F3B]"
                      />
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4">
                    {path === "/book" && (
                      <Link
                        href={path}
                        className="flex min-h-11 items-center text-xs font-medium text-[#254F3B] underline"
                      >
                        {t("Reservar cita", "Book appointment")}
                      </Link>
                    )}

                    {path === "/rewards" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={onClose}
                        className="min-h-11 text-xs font-medium text-[#254F3B] underline disabled:opacity-50"
                      >
                        {t("Ver mi tarjeta", "View my card")}
                      </button>
                    )}

                    {unread && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void markRead(item.id)}
                        className="min-h-11 text-xs font-medium text-[#254F3B] underline disabled:opacity-50"
                      >
                        {t("Marcar como leída", "Mark as read")}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {nextCursor !== null && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void loadNotifications(nextCursor)}
              className="min-h-11 w-full rounded-xl border border-[#254F3B] px-4 py-3 text-sm font-medium text-[#254F3B] disabled:opacity-50"
            >
              {busy
                ? t("Cargando...", "Loading...")
                : t("Ver más", "Load more")}
            </button>
          )}
        </>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
        >
          {t(
            "No se pudo completar la solicitud. Intenta nuevamente.",
            "We couldn't complete your request. Please try again.",
          )}
        </p>
      )}
    </section>
  );
}
