import { addTeffDays } from "../datetime";
import { selection, type Range } from "./summary";

export function technicianPeriod(
  today: string,
  q: Record<string, string | undefined>,
) {
  const period =
    q.period ?? (typeof q.range === "string" ? q.range.toLowerCase() : "week");
  const value = selection(today, { ...q, period });
  // Compare a partial week with the same weekdays one week earlier.
  if (period === "week") {
    const { from, to } = value.current;
    return {
      ...value,
      previous: { from: addTeffDays(from, -7), to: addTeffDays(to, -7) },
    };
  }
  return value;
}

type Employee = {
  id: number;
  name: string;
  active: boolean;
  isBookable: boolean;
};
type Sale = {
  id: number;
  saleAppointments: {
    appointment: {
      date: Date;
      employeeId: number;
      startTime: string;
      customer: { id: number; name: string };
    };
  }[];
  commissions: {
    employeeId: number;
    commissionBase: number;
    commissionAmount: number;
    status: string;
  }[];
  tips: { employeeId: number; amount: number }[];
  lineItems: {
    employeeId: number | null;
    itemType: string;
    itemName: string;
  }[];
};
type Entry = {
  id: number;
  day: string;
  time: string;
  customer: string;
  items: string[];
  production: number;
  commission: number;
  tips: number;
  shared: boolean;
  hasCommission: boolean;
};
function empty() {
  return { production: 0, commission: 0, tips: 0, pending: 0, sales: 0 };
}
function collect() {
  return {
    ...empty(),
    customers: new Set<number>(),
    activity: [] as Entry[],
    services: new Map<string, number>(),
  };
}
export function technicians(
  employees: Employee[],
  sales: Sale[],
  range: Range,
) {
  const records = new Map(employees.map((e) => [e.id, collect()]));
  const team = empty(),
    customers = new Set<number>(),
    issues: number[] = [];
  for (const s of sales) {
    const visits = s.saleAppointments
      .map((a) => a.appointment)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const dates = new Set(visits.map((v) => v.date.toISOString().slice(0, 10)));
    const day = Array.from(dates).find((d) => d >= range.from && d <= range.to);
    if (!day) continue;
    // A single commission cannot safely be spread over different service dates.
    const ids = new Set(
      [...s.commissions, ...s.tips].map((row) => row.employeeId),
    );
    if (
      dates.size !== 1 ||
      !ids.size ||
      [...ids].some((id) => !records.has(id))
    ) {
      issues.push(s.id);
      continue;
    }
    if (s.commissions.length) team.sales++;
    else issues.push(s.id);
    for (const id of ids) {
      const row = records.get(id)!;
      const own = visits.filter((v) => v.employeeId === id);
      const matches = own.length ? own : visits;
      const clients = new Map(
        matches.map((v) => [v.customer.id, v.customer.name]),
      );
      const commissions = s.commissions.filter((c) => c.employeeId === id);
      if (commissions.length) {
        row.sales++;
        for (const client of clients.keys()) {
          row.customers.add(client);
          customers.add(client);
        }
      }
      const items = s.lineItems.filter((i) => i.employeeId === id);
      for (const item of items)
        if (item.itemType === "SERVICE")
          row.services.set(
            item.itemName,
            (row.services.get(item.itemName) ?? 0) + 1,
          );
      const production = commissions.reduce((n, c) => n + c.commissionBase, 0);
      const commission = commissions.reduce(
        (n, c) => n + c.commissionAmount,
        0,
      );
      const pending = commissions.reduce(
        (n, c) => n + (c.status === "PENDING" ? c.commissionAmount : 0),
        0,
      );
      const tips = s.tips.reduce(
        (n, t) => n + (t.employeeId === id ? t.amount : 0),
        0,
      );
      for (const target of [row, team]) {
        target.production += production;
        target.commission += commission;
        target.pending += pending;
        target.tips += tips;
      }
      row.activity.push({
        id: s.id,
        day,
        time: matches[0].startTime,
        customer: [...clients.values()].join(", "),
        items: items.map((i) => i.itemName),
        production,
        commission,
        tips,
        shared: new Set(s.commissions.map((c) => c.employeeId)).size > 1,
        hasCommission: !!commissions.length,
      });
    }
  }
  const rows = employees.map((e) => {
    const { activity, customers, services, ...amounts } = records.get(e.id)!;
    return {
      ...e,
      ...amounts,
      customers: customers.size,
      average: amounts.sales
        ? Math.round(amounts.production / amounts.sales)
        : 0,
      services: [...services].sort((a, b) => b[1] - a[1]),
      activity: activity.sort(
        (a, b) =>
          b.day.localeCompare(a.day) ||
          b.time.localeCompare(a.time) ||
          b.id - a.id,
      ),
    };
  });
  return { team: { ...team, customers: customers.size }, issues, rows };
}
export type Report = ReturnType<typeof technicians>;
