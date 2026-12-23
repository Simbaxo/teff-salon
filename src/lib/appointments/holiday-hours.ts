// Date-specific holiday hours for the 2026–2027 holiday season.
// These do not recur automatically or alter the normal weekly schedule.
export type HolidayHours =
  | { closed: true }
  | { closed: false; openingMinutes: number; closingMinutes: number };

export function getHolidayHours(date: string): HolidayHours | undefined {
  switch (date) {
    case "2026-12-24":
    case "2026-12-31":
      return { closed: false, openingMinutes: 9 * 60, closingMinutes: 16 * 60 };
    case "2026-12-25":
    case "2027-01-01":
      return { closed: true };
    default:
      return undefined;
  }
}

// On special days closing is a hard finish time, not a latest start.
export function isOutsideHolidayHours(
  date: string,
  startMinutes: number,
  duration: number,
): boolean {
  const hours = getHolidayHours(date);
  if (!hours) return false;
  if (hours.closed) return true;

  return (
    startMinutes < hours.openingMinutes ||
    startMinutes >= hours.closingMinutes ||
    startMinutes + duration > hours.closingMinutes
  );
}
