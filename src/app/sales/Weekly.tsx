import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { addTeffDays, getTeffToday } from "@/lib/datetime";
import {
  dayLabel,
  methods,
  monday,
  money,
  normalize,
  validDate,
} from "@/lib/sales/report";
import { panel, btn, field, primary, Tag, Row, useData, read } from "./ui";
import type { WeeklyAuditResponse, WeeklyReviewStatus } from "./weekly-types";

const stamp = (v: string) =>
  new Date(v).toLocaleString("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "short",
    timeStyle: "short",
  });
export function byTechnician(d: WeeklyAuditResponse) {
  return d.checks
    .map((check) => {
      const id = check.employeeId;
      let name = "",
        production = 0,
        tips = 0,
        cash = 0;
      const rows = d.sales
        .flatMap((s) => {
          const t = s.technicians.find((x) => x.employeeId === id),
            prop = s.tips.filter((x) => x.employeeId === id);
          if (!t && !prop.length) return [];
          name = t?.name || prop[0].employeeName;
          production += t?.production ?? 0;
          for (const p of prop) {
            tips += p.amount;
            if (p.paymentMethod === "CASH") cash += p.amount;
          }
          return [
            {
              s,
              t,
              prop,
              day: s.serviceDates.length === 1 ? s.serviceDates[0] : "varios",
            },
          ];
        })
        .sort((a, b) => a.day.localeCompare(b.day));
      return { ...check, name, production, tips, cash, rows };
    })
    .sort(
      (a, b) =>
        Number(a.verified) - Number(b.verified) || a.name.localeCompare(b.name),
    );
}
export function Weekly({
  active,
  revision,
  open,
}: {
  active: boolean;
  revision: number;
  open: (id: number) => void;
}) {
  const now = monday();
  const requested = useSearchParams().get("week") ?? "";
  const [week, setWeek] = useState(() =>
    /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(requested) && validDate(requested) && monday(requested) === requested ? requested :
    getTeffToday() === now ? addTeffDays(now, -7) : now,
  );
  const [refresh, reload] = useState(0),
    [busy, lock] = useState(false),
    [msg, say] = useState(""),
    [q, search] = useState(""),
    [only, filter] = useState(false),
    [drafts, edit] = useState<Record<string, string>>({});
  const statusUrl = "/api/sales/weekly-review";
  const audit = useData<WeeklyAuditResponse>(
    active ? "/api/sales/weekly-audit?week=" + week : "",
    refresh + revision,
  );
  const review = useData<WeeklyReviewStatus>(
    active ? statusUrl + "?week=" + week : "",
    refresh + revision,
  );
  const d = audit.data,
    r = review.data;
  const teams = d ? byTechnician(d) : [],
    done = r?.status === "REVIEWED",
    pending = teams.filter((t) => !t.verified).length;
  const change = (w: string) => {
    setWeek(w);
    say("");
    search("");
    filter(false);
    reload((n) => n + 1);
  };
  async function save(check?: {
    employeeId: number;
    verified: boolean;
    note: string;
    version: string;
  }) {
    if (
      !d ||
      busy ||
      (!check &&
        !window.confirm(
          "¿Confirmar la revisión de todas las técnicas para la semana del " +
            dayLabel(week) +
            "?",
        ))
    )
      return;
    lock(true);
    say("");
    try {
      await read(statusUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ week, snapshotHash: d.snapshotHash, check }),
      });
      if (check)
        edit((prev) => {
          const copy = { ...prev };
          delete copy[week + "-" + check.employeeId];
          return copy;
        });
      say(check ? "Cambio guardado." : "Revisión semanal confirmada.");
      reload((n) => n + 1);
    } catch (e) {
      say((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const unsaved = teams.some((t) => {
    const text = drafts[week + "-" + t.employeeId];
    return text !== undefined && text !== t.note;
  });
  const visible = teams.filter(
    (t) => (!only || !t.verified) && normalize(t.name).includes(normalize(q)),
  );
  return (
    <section className="space-y-4">
      <div className={panel}>
        <h2 className="font-bold text-lg">Revisión por técnica</h2>
        <p className="my-2 text-sm text-neutral-600">
          Semana del servicio · {dayLabel(week)} –{" "}
          {dayLabel(addTeffDays(week, 6))}
        </p>
        <fieldset disabled={busy} className="flex flex-wrap gap-2">
          <button className={btn} onClick={() => change(addTeffDays(week, -7))}>
            ‹ Anterior
          </button>
          <input
            type="date"
            max={getTeffToday()}
            aria-label="Elegir semana"
            className={field + " max-w-44"}
            value={week}
            onChange={(e) => {
              if (validDate(e.target.value)) change(monday(e.target.value));
            }}
          />
          <button
            className={btn}
            disabled={week >= now}
            onClick={() => change(addTeffDays(week, 7))}
          >
            Siguiente ›
          </button>
          <button className={btn} onClick={() => change(now)}>
            Esta semana
          </button>
          <button className={btn} onClick={() => change(week)}>
            Actualizar
          </button>
        </fieldset>
      </div>
      {msg && (
        <p
          role="status"
          className="sticky top-1 z-10 rounded-xl bg-amber-50 p-3"
        >
          {msg}
        </p>
      )}
      {audit.error ||
        review.error ||
        (!d || !r ? (
          "Cargando revisión…"
        ) : d.snapshotHash !== r.snapshotHash ? (
          "Las ventas cambiaron. Pulsa Actualizar."
        ) : !d.sales.length ? (
          "Sin ventas en esta semana."
        ) : (
          <>
            <div className={panel + " space-y-2"}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b>
                  {done
                    ? "Semana confirmada"
                    : r.status === "OUTDATED"
                      ? "Ventas modificadas · revisar de nuevo"
                      : "Revisión en curso"}
                </b>
                <Tag>
                  {done
                    ? "Confirmada"
                    : teams.length -
                      pending +
                      " de " +
                      teams.length +
                      (teams.length === 1 ? " verificada" : " verificadas")}
                </Tag>
              </div>
              {r.reviewedAt && (
                <p className="text-sm">
                  Última confirmación · {r.reviewedBy} · {stamp(r.reviewedAt)}
                </p>
              )}
              <progress
                className="w-full accent-[#1f5a43]"
                value={done ? teams.length : teams.length - pending}
                max={teams.length || 1}
              />
              <Row
                label={
                  r.salesCount === 1
                    ? "1 venta neta"
                    : r.salesCount + " ventas netas"
                }
                value={r.salesTotal}
              />
              <Row
                label="Producción acreditada"
                value={teams.reduce((n, t) => n + t.production, 0)}
              />
              <Row
                label="Propinas"
                value={teams.reduce((n, t) => n + t.tips, 0)}
              />
              <p className="text-xs text-neutral-600">
                La producción puede incluir descuentos cubiertos por TEFF. Cada
                técnica solo suma su parte de una venta compartida.
              </p>
              {d.reviewIssues.map((i) => (
                <button
                  key={i.saleId}
                  className="block text-left text-sm font-bold text-red-700"
                  onClick={() => open(i.saleId)}
                >
                  Revisar #{i.saleId} ·{" "}
                  {i.codes.join(" · ").replaceAll("_", " ").toLowerCase()}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-3 items-center">
              <input
                className={field + " flex-1"}
                placeholder="Buscar técnica"
                aria-label="Buscar técnica"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
              {!done && (
                <button
                  className={btn}
                  aria-pressed={only}
                  onClick={() => filter(!only)}
                >
                  Pendientes ({pending})
                </button>
              )}
            </div>
            {!visible.length && <p>Sin técnicas para este filtro.</p>}
            {visible.map((t) => {
              const key = week + "-" + t.employeeId,
                note = drafts[key] ?? t.note;
              const mark = (verified: boolean) =>
                save({
                  employeeId: t.employeeId,
                  verified,
                  note,
                  version: t.version,
                });
              return (
                <details key={key} className={panel}>
                  <summary className="cursor-pointer text-[#1f5a43]">
                    <strong>{t.name}</strong> ·{" "}
                    {done || t.verified
                      ? "✓ Verificada"
                      : t.changed
                        ? "Ventas modificadas"
                        : t.note
                          ? "Diferencia reportada"
                          : "Pendiente"}
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-800">
                      <b>{money(t.production)} producción</b>
                      <span>{money(t.tips)} propinas</span>
                      <span>
                        {t.rows.length}{" "}
                        {t.rows.length === 1 ? "venta" : "ventas"}
                      </span>
                    </div>
                    {t.note && (
                      <p className="mt-2 text-sm break-words text-amber-800">
                        {t.verified ? "Observación · " : ""}
                        {t.note}
                      </p>
                    )}
                  </summary>
                  <div className="mt-3">
                    <Row label="Propinas en efectivo" value={t.cash} />
                    <Row
                      label="Propinas electrónicas"
                      value={t.tips - t.cash}
                    />
                    {[...new Set(t.rows.map((x) => x.day))].map((day) => {
                      const rows = t.rows.filter((x) => x.day === day);
                      return (
                        <section key={day} className="mt-3">
                          <div className="rounded-lg bg-neutral-100 px-2 py-1">
                            <Row
                              label={
                                day === "varios"
                                  ? "Ventas con varias fechas"
                                  : dayLabel(day)
                              }
                              value={rows.reduce(
                                (n, x) => n + (x.t?.production || 0),
                                0,
                              )}
                            />
                          </div>
                          {rows.map(({ s, t: tech, prop }) => (
                            <div
                              key={s.saleId}
                              className="border-b border-neutral-200 py-3 text-sm"
                            >
                              <button
                                onClick={() => open(s.saleId)}
                                className="text-left font-bold text-[#1f5a43] underline underline-offset-4"
                              >
                                #{s.saleId} · {s.customers.join(", ")} ↗
                              </button>
                              <div className="mt-1 flex flex-wrap gap-2">
                                {day === "varios" && (
                                  <Tag>
                                    {s.serviceDates.map(dayLabel).join(" / ")}
                                  </Tag>
                                )}
                                {s.technicians.length > 1 && (
                                  <Tag>Compartida</Tag>
                                )}
                                {s.discountTotal > 0 && (
                                  <Tag>Con descuento</Tag>
                                )}
                                {s.issues.length > 0 && <Tag>Revisar</Tag>}
                              </div>
                              {tech && !tech.services.length && (
                                <p>Sin desglose individual. Abre el recibo.</p>
                              )}
                              {tech?.services.map((i) => (
                                <Row
                                  key={i.id}
                                  label={
                                    (i.type === "SERVICE" ? "" : "+ ") + i.name
                                  }
                                  value={i.price}
                                />
                              ))}
                              <Row
                                label={<b>Producción</b>}
                                value={tech?.production || 0}
                              />
                              {prop.map((p, j) => (
                                <Row
                                  key={j}
                                  label={
                                    "Propina · " +
                                    (methods[p.paymentMethod] ||
                                      p.paymentMethod)
                                  }
                                  value={p.amount}
                                />
                              ))}
                            </div>
                          ))}
                        </section>
                      );
                    })}
                    {t.version && (
                      <p className="my-2 text-sm text-neutral-600">
                        {t.by} · {stamp(t.version)}
                      </p>
                    )}
                    {!done && (
                      <fieldset disabled={busy} className="mt-3 space-y-2">
                        <label className="text-sm">
                          Observaciones para administración
                          <textarea
                            className={field + " py-2"}
                            maxLength={500}
                            value={note}
                            onChange={(e) =>
                              edit({ ...drafts, [key]: e.target.value })
                            }
                            placeholder="Venta, valor y diferencia encontrada"
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button
                            className={btn}
                            disabled={!note.trim() && !t.verified}
                            onClick={() => mark(false)}
                          >
                            {t.verified && !note.trim()
                              ? "Reabrir"
                              : "Reportar diferencia"}
                          </button>
                          <button
                            disabled={
                              t.verified ||
                              t.rows.some((x) => x.s.issues.length)
                            }
                            className={primary}
                            onClick={() => {
                              if (
                                !t.note ||
                                window.confirm(
                                  "¿La diferencia quedó resuelta? Se conservará la observación.",
                                )
                              )
                                mark(true);
                            }}
                          >
                            Verificar {t.name}
                          </button>
                        </div>
                      </fieldset>
                    )}
                  </div>
                </details>
              );
            })}
            {!done && (
              <div className={panel}>
                <p className="mb-2 text-sm">
                  {unsaved
                    ? "Guarda las observaciones antes de confirmar."
                    : !d.canReview
                      ? "Resuelve las diferencias de las ventas antes de confirmar."
                      : pending
                        ? "Verifica cada técnica para habilitar la confirmación."
                        : "La confirmación registra la revisión de ventas. No paga la nómina."}
                </p>
                <button
                  disabled={
                    busy ||
                    unsaved ||
                    !!pending ||
                    !d.canReview ||
                    !teams.length
                  }
                  className={primary}
                  onClick={() => save()}
                >
                  Confirmar revisión semanal
                </button>
              </div>
            )}
          </>
        ))}
    </section>
  );
}
