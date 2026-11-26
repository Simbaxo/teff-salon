import {
  addTeffDays,
  getTeffDayOfWeek,
  getTeffDayStart,
  getTeffToday,
} from "@/lib/datetime";

export type RewardsReportingPeriod = "today" | "week" | "month" | "custom";

export type RewardsReportingRange = {
  period: RewardsReportingPeriod;
  startDate: string;
  endDate: string;
  start: Date;
  endExclusive: Date;
};

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export function resolveRewardsReportingPeriod(input: {
  period?: unknown;
  from?: unknown;
  to?: unknown;
}): RewardsReportingRange {
  const today = getTeffToday();

  let period: RewardsReportingPeriod =
    input.period === "today" ||
    input.period === "week" ||
    input.period === "custom"
      ? input.period
      : "month";

  let startDate = today;
  let endDate = today;

  if (period === "custom") {
    const { from, to } = input;

    if (
      isCalendarDate(from) &&
      isCalendarDate(to) &&
      from <= to &&
      from >= addTeffDays(today, -730) &&
      to <= today &&
      to <= addTeffDays(from, 365)
    ) {
      startDate = from;
      endDate = to;
    } else {
      period = "month";
    }
  }

  if (period === "week") {
    const dayOfWeek = getTeffDayOfWeek(today);

    const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

    startDate = addTeffDays(today, -daysSinceMonday);

    endDate = today;
  }

  if (period === "month") {
    startDate = `${today.slice(0, 7)}-01`;
    endDate = today;
  }

  return {
    period,
    startDate,
    endDate,

    start: getTeffDayStart(startDate),

    endExclusive: getTeffDayStart(addTeffDays(endDate, 1)),
  };
}
