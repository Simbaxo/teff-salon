"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Award,
  Star,
  ReceiptText,
  TrendingUp,
  Target,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Settings2,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { getTeffToday } from "@/lib/datetime";
import { money } from "@/lib/sales/report";
import {
  progress,
  copyPlan,
  december,
  rule,
  days,
  metrics,
  validPlan,
  type Plan,
  type Facts,
  type Rule,
} from "@/lib/receptionist/goals";
type Data = {
  plan: Plan | null;
  month: string;
  version: number;
  approved: boolean;
  token: string;
  today: string;
  facts: Facts | null;
  sync: string | null;
};
const button =
  "inline-flex justify-center items-center gap-2 min-h-11 rounded-xl bg-white border border-neutral-200 px-3 text-sm font-bold text-[#1f5a43] disabled:opacity-40 hover:border-[#1f5a43]";
const primary =
  "inline-flex justify-center items-center gap-2 min-h-11 rounded-xl bg-[#1f5a43] px-4 text-sm font-bold text-white disabled:opacity-40";
const input =
  "block w-full min-w-0 rounded-xl bg-white border border-neutral-300 p-2 mt-1 min-h-11 text-base font-normal";
function move(m: string, n: number) {
  const [y, k] = m.split("-").map(Number);
  return new Date(Date.UTC(y, k - 1 + n, 1)).toISOString().slice(0, 7);
}
function title(m: string) {
  return new Date(m + "-01T12:00Z").toLocaleDateString("es-CO", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
async function load(month: string, signal?: AbortSignal): Promise<Data> {
  const res = await fetch("/api/receptionist/goals?month=" + month, {
    cache: "no-store",
    signal,
  });
  if (!res.ok) throw Error();
  return res.json();
}
export default function Goals({
  owner,
  display = false,
}: {
  owner: boolean;
  display?: boolean;
}) {
  const [current, now] = useState(() => getTeffToday().slice(0, 7));
  const [month, setMonth] = useState(current);
  const [data, set] = useState<Data | null>(null),
    [error, fail] = useState(""),
    [refresh, retry] = useState(0),
    [busy, wait] = useState(false);
  const [draft, edit] = useState<Plan | null>(null);
  const [notice, notify] = useState("");
  const [fullscreen, allowFullscreen] = useState(false);
  useEffect(() => {
    if (display) allowFullscreen(!!document.fullscreenEnabled);
  }, [display]);
  const previous = useRef({ month: "", level: 0 });
  useEffect(() => {
    if (draft || busy) return;
    const ctl = new AbortController();
    let fetching = false;
    async function update() {
      if (fetching || document.hidden) return;
      fetching = true;
      try {
        const m = getTeffToday().slice(0, 7);
        if (ctl.signal.aborted) return;
        now(m);
        if (display && month !== m) {
          setMonth(m);
          return;
        }
        const result = await load(month, ctl.signal);
        if (!ctl.signal.aborted) {
          set(result);
          fail("");
        }
      } catch {
        if (!ctl.signal.aborted)
          fail(
            "No se pudieron actualizar las metas. Reintenta antes de usar estos datos.",
          );
      } finally {
        fetching = false;
      }
    }
    void update();
    const timer = setInterval(update, 120000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      ctl.abort();
      document.removeEventListener("visibilitychange", update);
    };
  }, [draft, busy, refresh, month, display]);
  const d = data?.month === month ? data : null;
  const p = d?.plan,
    f = d?.facts;
  const score = p && f && d ? progress(p, f, d.today) : null;
  const level =
    Math.floor(
      (score?.rows.find((r) => r.kind === "sales")?.percent ?? 0) / 25,
    ) * 25;
  useEffect(() => {
    if (!score) return;
    const old = previous.current;
    previous.current = { month, level };
    if (old.month === month && level > old.level && level > 0) {
      notify("¡Equipo TEFF! Llegamos al " + level + " % de la meta de ventas.");
      const t = setTimeout(() => notify(""), 6500);
      return () => clearTimeout(t);
    }
  }, [level, month, !!score]);
  function change(m: string) {
    setMonth(m);
    set(null);
    fail("");
    notify("");
  }
  async function save(action: "approve" | "save") {
    if (!d || busy) return;
    if (
      action === "approve" &&
      !confirm(
        "¿Confirmar y bloquear los resultados de " +
          title(month) +
          "? No se realizarán pagos.",
      )
    )
      return;
    wait(true);
    fail("");
    try {
      const res = await fetch("/api/receptionist/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          month,
          version: d.version,
          token: d.token,
          action,
          plan: draft,
        }),
      });
      if (!res.ok) {
        fail((await res.json())?.error || "No se pudo guardar.");
        return;
      }
      edit(null);
      set(null);
      retry((v) => v + 1);
    } catch {
      fail("No se pudo confirmar el cambio. Vuelve a cargar el mes.");
    } finally {
      wait(false);
    }
  }
  async function copy() {
    wait(true);
    fail("");
    try {
      const prev = await load(move(month, -1));
      if (!prev.plan) {
        fail("El mes anterior no tiene metas.");
        return;
      }
      edit(copyPlan(prev.plan, month));
    } catch {
      fail("No se pudo copiar el mes.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {display ? (
          <h1 className="font-bold tracking-widest text-[#1f5a43]">
            TEFF · METAS DEL EQUIPO
          </h1>
        ) : (
          <div className="flex items-center gap-2">
            <button
              className={button}
              disabled={!!draft || busy || month === "2000-01"}
              aria-label="Mes anterior"
              onClick={() => change(move(month, -1))}
            >
              <ChevronLeft size={17} />
            </button>
            <span className="min-w-36 text-center font-bold capitalize">
              {title(month)}
            </span>
            <button
              className={button}
              disabled={
                !!draft ||
                busy ||
                (!owner && month >= current) ||
                month === "2099-12"
              }
              aria-label="Mes siguiente"
              onClick={() => change(move(month, 1))}
            >
              <ChevronRight size={17} />
            </button>
            {current !== month && (
              <button
                className={button}
                disabled={!!draft || busy}
                onClick={() => change(current)}
              >
                Hoy
              </button>
            )}
          </div>
        )}
        {!draft && !display && (
          <div className="flex flex-wrap gap-2">
            {owner && d && !d.approved && (
              <button
                className={button}
                disabled={busy}
                onClick={() =>
                  edit(p ?? { ...copyPlan(december(), month), rules: [] })
                }
              >
                <Settings2 size={16} />
                Configurar metas
              </button>
            )}
            <Link
              className={button}
              target="_blank"
              rel="noopener"
              href="/receptionist/metas"
            >
              <Maximize2 size={16} />
              Pantalla del equipo
            </Link>
          </div>
        )}
        {display && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold capitalize">{title(month)}</span>
            {fullscreen && (
              <button
                aria-label="Alternar pantalla completa"
                className={button}
                onClick={async () => {
                  try {
                    if (document.fullscreenElement)
                      await document.exitFullscreen();
                    else await document.documentElement.requestFullscreen();
                  } catch {
                    allowFullscreen(false);
                  }
                }}
              >
                <Maximize2 size={18} />
              </button>
            )}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-900">
          {error}{" "}
          <button
            className="underline"
            onClick={() => {
              edit(null);
              retry((v) => v + 1);
            }}
          >
            Recargar
          </button>
        </p>
      )}
      {!d && !error && <p role="status">Actualizando metas…</p>}
      {draft && (
        <Editor
          month={month}
          p={draft}
          edit={edit}
          busy={busy}
          copy={copy}
          save={() => save("save")}
        />
      )}
      {d && !draft && (!p || !score?.rows.length) && (
        <div className="bg-white rounded-2xl p-8 text-center">
          Sin metas publicadas para este mes.
        </div>
      )}
      {d && !draft && p && f && score && score.rows.length > 0 && (
        <>
          {notice && (
            <div
              role="status"
              className="rounded-xl bg-amber-100 text-amber-950 p-3 text-center font-bold motion-safe:animate-pulse"
            >
              {notice}
            </div>
          )}
          <section className="rounded-3xl bg-gradient-to-br from-[#103f32] to-[#24624c] text-white p-5 sm:p-7 shadow-sm">
            <div className="flex flex-wrap justify-between gap-4 items-center">
              <div>
                <div className="flex gap-2 items-center text-[#f5d696] text-xs font-bold tracking-[.14em] uppercase">
                  <Award size={20} /> Bono por persona ·{" "}
                  {d.approved ? "Confirmado" : "Provisional"}
                </div>
                <div className="mt-2 flex gap-2 items-baseline flex-wrap">
                  <strong className="text-4xl sm:text-5xl tracking-tight">
                    {money(score.earned)}
                  </strong>
                  <span className="text-emerald-50">
                    de {money(score.maximum)}
                  </span>
                </div>
                <p className="mt-2 text-sm">
                  {score.rows.filter((r) => r.met).length} de{" "}
                  {score.rows.length} metas alcanzadas ·{" "}
                  {d.approved
                    ? "Resultados finales"
                    : money(score.maximum - score.earned) + " por alcanzar"}
                </p>
              </div>
              <div className="text-sm">
                <p>
                  {p.start} — {p.end}
                </p>
                <p className="text-[#f5d696] font-bold mt-1">
                  {d.today < p.start
                    ? "Próximo período"
                    : d.today > p.end
                      ? d.approved
                        ? "Período confirmado"
                        : "Pendiente de aprobación"
                      : score.remaining +
                        (score.remaining === 1
                          ? " día de apertura restante"
                          : " días de apertura restantes")}
                </p>
              </div>
            </div>
            <p className="text-xs mt-4 text-emerald-50">
              Avance del bono máximo
            </p>
            <div className="grid grid-cols-4 gap-2 mt-1">
              {[25, 50, 75, 100].map((n) => (
                <div
                  key={n}
                  className={
                    "rounded-lg text-center py-1 text-xs font-bold " +
                    (score.maximum && score.earned * 100 >= score.maximum * n
                      ? "bg-[#f5d696] text-[#103f32]"
                      : "bg-white/10")
                  }
                >
                  {n}%
                </div>
              ))}
            </div>
          </section>
          <div className="grid gap-3 sm:grid-cols-2">
            {score.rows.map((r, i) => {
              const monetary = ["sales", "extra", "ticket"].includes(r.kind);
              const fmt = (v: number) =>
                monetary ? money(Math.floor(v)) : v.toLocaleString("es-CO");
              const Icon = {
                sales: TrendingUp,
                extra: Sparkles,
                reviews: Star,
                ticket: ReceiptText,
                members: Award,
                manual: Target,
              }[r.kind];
              const reviewOK =
                f.reviews > 0 &&
                f.stars * 10 >= Math.round(p.rating * 10) * f.reviews;
              return (
                <article
                  key={i}
                  className="rounded-2xl border border-neutral-200 p-4 sm:p-5 bg-white shadow-sm min-w-0"
                >
                  <div className="flex justify-between items-center gap-2">
                    <h2 className="font-bold text-[#1f5a43] flex gap-2 items-center break-words">
                      <Icon size={19} className="shrink-0" />
                      {r.label}
                    </h2>
                    {r.met ? (
                      <span className="text-xs font-bold text-emerald-800 inline-flex gap-1">
                        <CheckCircle2 size={15} />
                        Lograda
                      </span>
                    ) : (
                      <b className="text-sm text-neutral-600">{r.percent}%</b>
                    )}
                  </div>
                  <p className="mt-4 text-sm text-neutral-600">
                    <strong className="text-2xl text-neutral-900">
                      {fmt(r.value)}
                    </strong>{" "}
                    / {fmt(r.target)}
                  </p>
                  <progress
                    aria-label={r.label}
                    value={r.percent}
                    max={100}
                    className="my-2 h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-neutral-100 [&::-webkit-progress-value]:bg-[#297354] accent-[#297354]"
                  />
                  <div className="text-sm text-neutral-600 space-y-1">
                    {r.left > 0 && (
                      <p>
                        {r.kind === "ticket" ? "Brecha del promedio" : "Faltan"}{" "}
                        · {fmt(r.left)}
                      </p>
                    )}
                    {r.kind === "reviews" && (
                      <>
                        <p
                          className={
                            reviewOK ? "text-emerald-800" : "text-amber-800"
                          }
                        >
                          Promedio{" "}
                          {f.reviews
                            ? (f.stars / f.reviews).toLocaleString("es-CO", {
                                maximumFractionDigits: 3,
                              })
                            : "—"}{" "}
                          / 5 · mínimo {p.rating.toLocaleString("es-CO")}{" "}
                          {reviewOK ? "✓" : "· pendiente"}
                        </p>
                        <p className="text-xs">
                          {f.reviews} reseñas nuevas en el período
                        </p>
                      </>
                    )}
                    {r.kind === "ticket" && !r.manual && (
                      <p>{f.count} ventas finalizadas</p>
                    )}
                    {["sales", "extra"].includes(r.kind) &&
                      !r.manual &&
                      d.today >= p.start &&
                      d.today <= p.end && (
                        <>
                          {(r.kind === "sales" ||
                            !score.rows.some(
                              (row) => row.kind === "sales" && !row.manual,
                            )) && (
                            <p>
                              Proyección al cierre · {money(score.projected)}
                            </p>
                          )}
                          {!r.met && (
                            <p
                              className={
                                r.behind ? "text-amber-800" : "text-emerald-800"
                              }
                            >
                              {score.remaining
                                ? money(r.daily) +
                                  " por día · " +
                                  (r.behind
                                    ? "Por debajo del ritmo"
                                    : "En ritmo")
                                : "Sin días de apertura restantes"}
                            </p>
                          )}
                        </>
                      )}
                    {r.manual && <p>Registro manual</p>}
                  </div>
                  <div className="mt-4 border-t border-neutral-100 pt-3 flex justify-between text-sm font-bold text-[#1f5a43]">
                    <span>
                      {r.kind === "extra"
                        ? "Bono adicional"
                        : "Bono por persona"}
                    </span>
                    {money(r.bonus)}
                  </div>
                </article>
              );
            })}
          </div>
          <p className="text-sm text-neutral-600">
            Ventas de servicios con adicionales después de descuentos, sin
            propinas ni recargos Bold. El ticket se calcula por venta
            finalizada. Solo cuentan las reseñas nuevas del período. Los bonos
            requieren confirmación final.
          </p>
          {!d.approved && (
            <p className="text-xs text-neutral-500">
              Última sincronización de Google ·{" "}
              {d.sync
                ? new Date(d.sync).toLocaleString("es-CO", {
                    timeZone: "America/Bogota",
                  })
                : "Sin confirmar"}
            </p>
          )}
          {owner && !d.approved && d.today > p.end && (
            <button
              className={primary}
              disabled={busy || !!error}
              onClick={() => save("approve")}
            >
              Confirmar resultados · {money(score.earned)} por persona
            </button>
          )}
        </>
      )}
    </div>
  );
}
function Editor({
  month,
  p,
  edit,
  busy,
  copy,
  save,
}: {
  month: string;
  p: Plan;
  edit: (p: Plan | null) => void;
  busy: boolean;
  copy: () => void;
  save: () => void;
}) {
  const patch = (i: number, change: Partial<Rule>) =>
    edit({
      ...p,
      rules: p.rules.map((r, j) => (j === i ? { ...r, ...change } : r)),
    });
  const ok = validPlan(month, p);
  return (
    <fieldset
      disabled={busy}
      className="space-y-4 bg-white rounded-2xl p-4 min-w-0"
    >
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <h2 className="text-lg font-bold">Configuración de metas</h2>
        <button
          className={button}
          onClick={() =>
            confirm(
              "¿Reemplazar este borrador con las metas anteriores y reiniciar avances manuales?",
            ) && copy()
          }
        >
          Copiar mes anterior
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3 text-sm">
        {(["start", "end"] as const).map((k) => (
          <label key={k} className="min-w-0">
            {k === "start" ? "Desde" : "Hasta"}
            <input
              className={input}
              type="date"
              value={p[k]}
              onChange={(e) =>
                edit({
                  ...p,
                  [k]: e.target.value,
                  closed: p.closed.filter((d) =>
                    k === "start" ? d >= e.target.value : d <= e.target.value,
                  ),
                })
              }
            />
          </label>
        ))}
        <label>
          Promedio mínimo de Google
          <input
            className={input}
            type="number"
            step=".1"
            min={1}
            max={5}
            value={p.rating}
            onChange={(e) => edit({ ...p, rating: Number(e.target.value) })}
          />
        </label>
      </div>
      {p.start.startsWith(month + "-") &&
        p.end.startsWith(month + "-") &&
        p.start <= p.end && (
          <details>
            <summary className="cursor-pointer font-semibold">
              Días sin apertura · {p.closed.length}
            </summary>
            <p className="my-2 text-sm">
              Selecciona los días cerrados para ajustar el ritmo diario y la
              proyección.
            </p>
            <div className="flex flex-wrap gap-1">
              {days(p).map((d) => (
                <button
                  key={d}
                  className={
                    button +
                    " aria-pressed:bg-[#1f5a43] aria-pressed:text-white"
                  }
                  aria-pressed={p.closed.includes(d)}
                  onClick={() =>
                    edit({
                      ...p,
                      closed: p.closed.includes(d)
                        ? p.closed.filter((x) => x !== d)
                        : [...p.closed, d],
                    })
                  }
                >
                  {d.slice(-2)}
                </button>
              ))}
            </div>
          </details>
        )}
      {p.rules.map((r, i) => (
        <div key={i} className="rounded-xl bg-neutral-50 p-3 text-sm space-y-3">
          <div className="flex flex-wrap gap-3 items-center">
            <b>{metrics[r.kind]}</b>
            <label>
              <input
                type="checkbox"
                checked={r.enabled}
                onChange={(e) => patch(i, { enabled: e.target.checked })}
              />{" "}
              Activa
            </label>
            {r.kind !== "reviews" && r.kind !== "manual" && (
              <label>
                <input
                  type="checkbox"
                  checked={r.manual}
                  onChange={(e) =>
                    patch(i, { manual: e.target.checked, value: 0 })
                  }
                />{" "}
                Registro manual
              </label>
            )}
            <button
              className="ml-auto text-red-700 p-2"
              onClick={() =>
                edit({ ...p, rules: p.rules.filter((_, j) => j !== i) })
              }
            >
              Quitar
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {r.kind === "manual" && (
              <label>
                Nombre para el equipo
                <input
                  className={input}
                  value={r.label}
                  maxLength={60}
                  onChange={(e) => patch(i, { label: e.target.value })}
                />
              </label>
            )}
            {(["target", "bonus", "value"] as const).map((k) =>
              k === "value" && !r.manual ? null : (
                <label key={k}>
                  {k === "target"
                    ? "Objetivo"
                    : k === "bonus"
                      ? "Bono por persona (COP)"
                      : "Avance manual"}
                  <input
                    className={input}
                    type="number"
                    inputMode="numeric"
                    min={k === "target" ? 1 : 0}
                    value={r[k]}
                    onChange={(e) => patch(i, { [k]: Number(e.target.value) })}
                  />
                </label>
              ),
            )}
          </div>
        </div>
      ))}
      <select
        className={input}
        value=""
        aria-label="Agregar meta"
        disabled={p.rules.length >= 12}
        onChange={(e) =>
          edit({
            ...p,
            rules: [...p.rules, rule(e.target.value as Rule["kind"])],
          })
        }
      >
        <option value="" disabled>
          + Agregar meta
        </option>
        {(Object.keys(metrics) as Rule["kind"][])
          .filter((k) => k === "manual" || !p.rules.some((r) => r.kind === k))
          .map((k) => (
            <option key={k} value={k}>
              {metrics[k]}
            </option>
          ))}
      </select>
      {!ok && (
        <p className="text-sm text-amber-800">
          Agrega al menos una meta. Revisa las fechas del mes, los montos y el
          promedio (1 a 5). La meta extra debe superar la principal.
        </p>
      )}
      <div className="flex gap-2">
        <button disabled={!ok} className={primary} onClick={save}>
          Guardar metas
        </button>
        <button className={button} onClick={() => edit(null)}>
          Cancelar
        </button>
      </div>
    </fieldset>
  );
}
