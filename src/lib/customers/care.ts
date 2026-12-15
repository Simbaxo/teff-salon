import { normalize, dayOf } from "../sales/report";
import { normalizePhoneNumber } from "../phone";
export const segments = {
  active: "Activos · 0–30 días",
  return: "Por regresar · 31–45 días",
  risk: "En riesgo · 46–60 días",
  lost: "Inactivos · 61+ días",
  birthday: "Cumpleaños del mes",
  expiry: "Beneficio por vencer · 7 días",
  stamp: "A un sello",
  due: "Contactar hoy",
  all: "Todos",
};
export const outcomes = [
  "Contactada",
  "Agendó cita",
  "Contactar después",
  "Sin respuesta",
  "No contactar",
];
export const fields = {
  tech: "Técnica preferida",
  services: "Servicios habituales",
  color: "Color de esmalte",
  shape: "Forma",
  length: "Largo",
  language: "Idioma",
  drink: "Bebida",
  birthday: "Cumpleaños (MM-DD)",
  notes: "Notas internas",
};
export type Prefs = Partial<Record<keyof typeof fields, string>>;
export const gap = (today: string, last: string) =>
  Math.round((Date.parse(today) - Date.parse(last)) / 86400000);
export function segment(n: number) {
  return n <= 30 ? "active" : n <= 45 ? "return" : n <= 60 ? "risk" : "lost";
}
export function search(
  c: {
    name: string;
    email: string | null;
    phone: string | null;
    bookings: number[];
  },
  query: string,
) {
  const q = normalize(query);
  if (!q) return true;
  if (/^#?\d+$/.test(q) && c.bookings.includes(Number(q.replace("#", ""))))
    return true;
  if (/^[+()\d. -]+$/.test(q)) {
    const d = q.replace(/\D/g, "");
    return d.length >= 3 && !!c.phone?.replace(/\D/g, "").includes(d);
  }
  return [c.name, c.email || ""].some((x) => normalize(x).includes(q));
}
export function similar(
  a: { name: string; email: string | null; phone: string | null },
  b: typeof a,
) {
  return (
    normalize(a.name) === normalize(b.name) ||
    !!(
      a.email && a.email.trim().toLowerCase() === b.email?.trim().toLowerCase()
    ) ||
    !!(
      a.phone &&
      normalizePhoneNumber(a.phone) &&
      normalizePhoneNumber(a.phone) === normalizePhoneNumber(b.phone || "")
    )
  );
}
export type Touch = { kind: string; createdAt: Date; due: string | null };
export function permission(
  c: {
    phone: string | null;
    noOutreach: boolean;
    loyaltyMember: {
      status: string;
      verifiedPhone: string | null;
      phoneVerifiedAt: Date | null;
      whatsappConsent: boolean;
      termsAcceptedAt: Date | null;
      privacyPolicyAcceptedAt: Date | null;
      termsVersion: string | null;
      privacyPolicyVersion: string | null;
    } | null;
  },
  last: Touch | undefined,
  today: string,
  booked: boolean,
) {
  const m = c.loyaltyMember;
  if (c.noOutreach) return "No contactar";
  if (booked) return "Ya tiene cita";
  if (
    !c.phone ||
    !normalizePhoneNumber(c.phone) ||
    !m?.whatsappConsent ||
    m.status !== "ACTIVE" ||
    !m.termsVersion?.trim() ||
    !m.privacyPolicyVersion?.trim() ||
    ![m.phoneVerifiedAt, m.termsAcceptedAt, m.privacyPolicyAcceptedAt].every(
      (d) => d && d.getTime() <= Date.now(),
    ) ||
    m.verifiedPhone !== c.phone
  )
    return "Sin autorización de marketing verificada";
  if (last?.due && last.due > today) return "Programado para " + last.due;
  if (last && dayOf(last.createdAt) >= today) return "Ya gestionado hoy";
  return "";
}
export type Service = {
  id: number | null;
  name: string;
  tech: string;
  employeeId: number | null;
  category: string;
};
export type Visit = {
  day: string;
  key: string;
  amount: number | null;
  items: Service[];
};
export function common(values: string[]) {
  const counts = new Map<string, number>();
  for (const x of values) if (x) counts.set(x, (counts.get(x) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}
export function metrics(
  rows: {
    visits: Visit[];
    missed: string[];
    memberSince: string;
    contacts: string[];
  }[],
  month: string,
) {
  const inMonth = (day: string) => day.startsWith(month);
  let fresh = 0,
    repeat = 0,
    total = 0,
    paid = 0,
    missed = 0,
    visits = 0,
    recovered = 0,
    interval = 0,
    intervals = 0,
    members = 0;
  const services: string[] = [],
    techs = new Map<string, { clients: number; returning: number }>();
  const ranking = rows
    .map((r, index) => {
      const current = r.visits.filter((v) => inMonth(v.day));
      missed += r.missed.filter(inMonth).length;
      visits += current.length;
      if (current.length) {
        if (inMonth(r.visits.at(-1)!.day)) fresh++;
        else repeat++;
        if (r.memberSince && r.memberSince.slice(0, 7) <= month) members++;
        if (
          current.some((v) =>
            r.contacts.some((d) => gap(v.day, d) > 0 && gap(v.day, d) <= 30),
          )
        )
          recovered++;
        const staff = new Set<string>();
        for (const v of current) {
          const prev = r.visits[r.visits.indexOf(v) + 1];
          if (prev && prev.day !== v.day) {
            interval += gap(v.day, prev.day);
            intervals++;
          }
          if (v.amount !== null) {
            total += v.amount;
            paid++;
          }
          for (const s of v.items) {
            services.push(s.name);
            if (s.tech) staff.add(s.tech);
          }
        }
        for (const t of staff) {
          const data = techs.get(t) || { clients: 0, returning: 0 };
          data.clients++;
          if (
            r.visits.filter(
              (v) =>
                v.day.slice(0, 7) <= month && v.items.some((i) => i.tech === t),
            ).length > 1
          )
            data.returning++;
          techs.set(t, data);
        }
      }
      return {
        index,
        count: current.length,
        amount: current.reduce((sum, v) => sum + (v.amount || 0), 0),
      };
    })
    .filter((r) => r.count);
  const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);
  return {
    values: {
      "Clientes atendidos": fresh + repeat,
      Nuevos: fresh,
      Recurrentes: repeat,
      "Recurrentes (%)": pct(repeat, fresh + repeat),
      "Días entre visitas": Math.round(interval / (intervals || 1)),
      "Ticket promedio": Math.round(total / (paid || 1)),
      "Inasistencia (%)": pct(missed, visits + missed),
      "Adopción Rewards (%)": pct(members, fresh + repeat),
      "Regresaron tras contacto": recovered,
    },
    ranking,
    services: common(services),
    techs: [...techs].map(
      ([name, x]) => [name, pct(x.returning, x.clients)] as const,
    ),
  };
}
