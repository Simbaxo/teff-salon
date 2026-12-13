import { isOutsideStaffScheduleHours } from "./staff-scheduling";

type ReservationService = {
  id: number;
  employeeId: number;
  startTime: string;
  duration: number;
};

function toMinutes(time: string): number {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error("INVALID_TIME");
  }

  const [hours, minutes] = time.split(":").map(Number);

  return hours * 60 + minutes;
}

function toTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;

  return `${String(hours).padStart(2, "0")}:${String(remainder).padStart(
    2,
    "0",
  )}`;
}

export function buildReservationReschedulePlan(
  services: ReservationService[],
  date: string,
  startTime: string,
) {
  if (services.length === 0) {
    throw new Error("EMPTY_RESERVATION");
  }

  const ordered = [...services].sort(
    (a, b) => toMinutes(a.startTime) - toMinutes(b.startTime) || a.id - b.id,
  );

  const originalStart = toMinutes(ordered[0].startTime);
  const requestedStart = toMinutes(startTime);
  const offset = requestedStart - originalStart;

  const appointments = ordered.map((service) => {
    if (!Number.isSafeInteger(service.duration) || service.duration <= 0) {
      throw new Error("INVALID_DURATION");
    }

    const startMinutes = toMinutes(service.startTime) + offset;
    const endMinutes = startMinutes + service.duration;

    if (startMinutes < 0 || startMinutes >= 1440 || endMinutes > 1440) {
      throw new Error("RESERVATION_EXCEEDS_DAY");
    }

    const newStartTime = toTime(startMinutes);

    return {
      id: service.id,
      employeeId: service.employeeId,
      duration: service.duration,
      startTime: newStartTime,
      startMinutes,
      endMinutes,
      outsideHours: isOutsideStaffScheduleHours(date, newStartTime),
    };
  });

  return {
    date,
    startTime,
    appointments,
    outsideHours: appointments.some((appointment) => appointment.outsideHours),
  };
}
