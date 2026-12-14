"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { addTeffDays, getTeffDayOfWeek } from "@/lib/datetime";

type UpcomingCalendarProps = {
  today: string;
  selectedDate: string;
  reservationCounts: Record<string, number>;
  onSelectDate: (date: string) => void;
};

const weekdays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function getMonthStart(date: string) {
  return `${date.slice(0, 7)}-01`;
}

function changeMonth(date: string, offset: number) {
  const [year, month] = date.split("-").map(Number);

  return new Date(Date.UTC(year, month - 1 + offset, 1))
    .toISOString()
    .slice(0, 10);
}

function formatMonth(date: string) {
  const label = new Intl.DateTimeFormat("es-CO", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00.000Z`));

  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatAccessibleDate(date: string) {
  return new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00.000Z`));
}

export default function UpcomingCalendar({
  today,
  selectedDate,
  reservationCounts,
  onSelectDate,
}: UpcomingCalendarProps) {
  const monthStart = getMonthStart(selectedDate);
  const currentMonth = getMonthStart(today);

  const nextMonth = changeMonth(monthStart, 1);

  const daysInMonth = Number(addTeffDays(nextMonth, -1).slice(8, 10));

  // Monday is the first day of the calendar week.
  const leadingDays = (getTeffDayOfWeek(monthStart) + 6) % 7;

  const totalCells = Math.ceil((leadingDays + daysInMonth) / 7) * 7;

  const calendarDays = Array.from({ length: totalCells }, (_, index) => {
    const dayNumber = index - leadingDays + 1;

    if (dayNumber < 1 || dayNumber > daysInMonth) {
      return null;
    }

    return addTeffDays(monthStart, dayNumber - 1);
  });

  const monthlyReservations = calendarDays.reduce(
    (total, date) => total + (date ? (reservationCounts[date] ?? 0) : 0),
    0,
  );

  const daysWithReservations = calendarDays.filter(
    (date) => date && (reservationCounts[date] ?? 0) > 0,
  ).length;

  function navigateMonth(offset: number) {
    const destination = changeMonth(monthStart, offset);

    if (destination < currentMonth) return;

    const firstAvailableDate = Object.keys(reservationCounts)
      .filter(
        (date) =>
          date.startsWith(destination.slice(0, 7)) &&
          date >= today &&
          reservationCounts[date] > 0,
      )
      .sort()[0];

    onSelectDate(
      firstAvailableDate ??
        (destination === currentMonth ? today : destination),
    );
  }

  return (
    <section
      aria-label="Calendario de próximas citas"
      className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm"
    >
      {/* Calendar header */}
      <div className="bg-[#1F5A43] px-4 py-5 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            aria-label="Mes anterior"
            disabled={monthStart <= currentMonth}
            onClick={() => navigateMonth(-1)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition-colors hover:bg-white/20 disabled:opacity-30"
          >
            <ChevronLeft size={22} />
          </button>

          <div className="min-w-0 text-center">
            <h2
              aria-live="polite"
              className="text-base font-bold text-white sm:text-xl"
            >
              {formatMonth(monthStart)}
            </h2>

            <p className="mt-1 text-xs font-medium text-[#E8D49A] sm:text-sm">
              {monthlyReservations}{" "}
              {monthlyReservations === 1 ? "reserva" : "reservas"}
              {" · "}
              {daysWithReservations}{" "}
              {daysWithReservations === 1 ? "día con citas" : "días con citas"}
            </p>
          </div>

          <button
            type="button"
            aria-label="Mes siguiente"
            onClick={() => navigateMonth(1)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <ChevronRight size={22} />
          </button>
        </div>
      </div>

      {/* Calendar body */}
      <div className="p-2.5 sm:p-5">
        <div className="mb-2 grid grid-cols-7 gap-1">
          {weekdays.map((weekday) => (
            <div
              key={weekday}
              className="py-2 text-center text-xs font-semibold text-neutral-500 sm:text-sm"
            >
              {weekday}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {calendarDays.map((date, index) => {
            if (!date) {
              return <div key={`empty-${index}`} aria-hidden="true" />;
            }

            const dayNumber = Number(date.slice(8, 10));
            const count = reservationCounts[date] ?? 0;

            const isToday = date === today;
            const isSelected = date === selectedDate;
            const isPast = date < today;
            const hasReservations = count > 0;

            return (
              <button
                key={date}
                type="button"
                disabled={isPast}
                aria-pressed={isSelected}
                aria-current={isToday ? "date" : undefined}
                aria-label={`${formatAccessibleDate(date)}, ${count} ${
                  count === 1 ? "reserva" : "reservas"
                }`}
                onClick={() => onSelectDate(date)}
                className={`relative flex min-h-[64px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border py-2 transition-colors sm:min-h-[88px] ${
                  isPast
                    ? "cursor-default border-transparent bg-neutral-50 text-neutral-300"
                    : isSelected
                      ? "border-[#1F5A43] bg-[#1F5A43] text-white shadow-sm"
                      : isToday
                        ? "border-[#1F5A43] bg-white text-[#1F5A43]"
                        : hasReservations
                          ? "border-[#D4E7DA] bg-[#EDF6F0] text-[#1F5A43] hover:bg-[#DCEEE3]"
                          : "border-neutral-100 bg-white text-neutral-700 hover:bg-neutral-50"
                }`}
              >
                {isToday && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#D4AF58] sm:right-2 sm:top-2 sm:h-2 sm:w-2"
                  />
                )}

                <span className="text-sm font-bold sm:text-lg">
                  {dayNumber}
                </span>

                {hasReservations && !isPast ? (
                  <span
                    className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold sm:h-6 sm:min-w-6 sm:text-xs ${
                      isSelected
                        ? "bg-[#E8D49A] text-[#174632]"
                        : "bg-[#1F5A43] text-white"
                    }`}
                  >
                    {count}
                  </span>
                ) : (
                  <span aria-hidden="true" className="h-5 sm:h-6" />
                )}
              </button>
            );
          })}
        </div>

        {/* Calendar legend and today shortcut */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 pt-4">
          <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#1F5A43]" />
              Con reservas
            </span>

            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#D4AF58]" />
              Hoy
            </span>
          </div>

          <button
            type="button"
            onClick={() => onSelectDate(today)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#D4E7DA] bg-[#EDF6F0] px-4 text-sm font-semibold text-[#1F5A43] hover:bg-[#DCEEE3]"
          >
            <CalendarDays size={16} />
            Ir a hoy
          </button>
        </div>
      </div>
    </section>
  );
}
