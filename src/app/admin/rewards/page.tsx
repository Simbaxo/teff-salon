import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import {
  ChartNoAxesCombined,
  Users,
  HeartHandshake,
  Gift,
  Wallet,
  Activity,
  Settings,
  ArrowUpRight,
} from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";
import { resolveRewardsReportingPeriod } from "@/lib/loyalty/owner-reporting-period";
import { loadOwnerRewardsSummary } from "@/lib/loyalty/owner-rewards-summary";
import { getRewardsLaunchBlockers } from "@/lib/loyalty/owner-program-launch";
import { getLoyaltyLocalDate } from "@/lib/loyalty/dates";
import { directory, comparisons } from "@/lib/loyalty/owner-directory";
import { filters, segment, type Segment } from "@/lib/loyalty/owner-insights";
import { notificationStatusLabels } from "@/lib/loyalty/owner-notification-labels";
import RewardsAnalytics from "./RewardsAnalytics";
import RewardsCampaigns from "./RewardsCampaigns";
import RewardsFinancials from "./RewardsFinancials";
import Simulator from "./Simulator";
export const dynamic = "force-dynamic";
const tabs = [
  ["summary", "Resumen", ChartNoAxesCombined],
  ["members", "Miembros", Users],
  ["retention", "Retención", HeartHandshake],
  ["campaigns", "Campañas", Gift],
  ["finance", "Rentabilidad", Wallet],
  ["ops", "Operaciones", Activity],
  ["settings", "Configuración", Settings],
] as const;
const panel =
  "rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5";
const button =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-3 text-sm font-semibold text-[#20563f] hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[.98]";
const selected =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#20563f] px-3 py-3 text-sm font-bold text-white shadow-[inset_0_-3px_0_#cfab64] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20563f]";
const money = (n: number) => "$" + n.toLocaleString("es-CO");
const date = (d: Date) =>
  d.toLocaleDateString("es-CO", {
    timeZone: "America/Bogota",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
function Cards({ rows }: { rows: [string, string | number, string?][] }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {rows.map(([label, value, href]) => {
        const content = (
          <>
            <span className="flex justify-between gap-1 text-sm text-neutral-600">
              {label}
              {href && <ArrowUpRight size={16} className="shrink-0" />}
            </span>
            <strong className="mt-2 block break-words text-xl text-[#20563f] sm:text-2xl">
              {value.toLocaleString("es-CO")}
            </strong>
          </>
        );
        return href ? (
          <Link
            prefetch={false}
            key={label}
            className={panel + " hover:border-emerald-700 hover:bg-emerald-50"}
            href={href}
          >
            {content}
          </Link>
        ) : (
          <div key={label} className={panel}>
            {content}
          </div>
        );
      })}
    </div>
  );
}
const names = {
  WELCOME: "Bienvenida",
  VISIT_MILESTONE: "Por sellos",
  MANUAL: "Manual",
  BIRTHDAY: "Cumpleaños",
  REFERRAL: "Referidos",
};
function Members({
  rows,
  q,
  filter,
  page,
  goal,
}: {
  rows: Awaited<ReturnType<typeof directory>>;
  q: string;
  filter: Segment;
  page: number;
  goal: number;
}) {
  const pages = Math.max(1, Math.ceil(rows.length / 12)),
    current = Math.min(page, pages);
  const query = new URLSearchParams({ q, filter }).toString();
  return (
    <section className={panel + " space-y-4"}>
      <form className="flex flex-wrap gap-2">
        <input type="hidden" name="tab" value="members" />
        <input
          className="min-w-0 grow rounded-xl border border-neutral-300 p-3"
          aria-label="Nombre o número de miembro"
          placeholder="Nombre o # de miembro"
          name="q"
          maxLength={80}
          defaultValue={q}
        />
        <select
          className="max-w-full rounded-xl border border-neutral-300 p-3"
          aria-label="Segmento"
          name="filter"
          defaultValue={filter}
        >
          {Object.entries(filters).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <button className={selected}>Buscar</button>
        <Link href="?tab=members" className={button}>
          Limpiar
        </Link>
      </form>
      <div className="flex items-center justify-between gap-2">
        <b>{rows.length} resultados</b>
        <a href={"/api/admin/rewards/export?" + query} className={button}>
          Exportar a Excel ↗
        </a>
      </div>
      <p className="text-xs text-neutral-600">
        Saldos registrados al consultar. La elegibilidad se valida al cobrar.
        Los plazos de vencimiento son acumulativos.
      </p>
      {rows.slice((current - 1) * 12, current * 12).map((m) => (
        <article
          key={m.id}
          className="grid gap-3 border-t border-neutral-200 pt-4 text-sm sm:grid-cols-[1.3fr_1fr_1.3fr_auto] sm:items-center"
        >
          <div>
            <strong className="text-base">{m.name}</strong> · #{m.id}
            <p className="text-neutral-600">
              {m.flags.paused
                ? "Suspendido"
                : m.flags.review
                  ? "En revisión"
                  : m.flags.near
                    ? "A un sello"
                    : "Activo"}{" "}
              {m.apple ? " · Apple" : ""}
              {m.google ? " · Google" : ""}
            </p>
          </div>
          <div>
            <b className="text-[#20563f]">
              {m.stamps} / {goal} sellos
            </b>
            <p>{m.visits} visitas válidas</p>
            {m.last && <p>Última · {date(m.last)}</p>}
          </div>
          <div>
            {m.rewards.length
              ? m.rewards.map((r, i) => (
                  <p key={i}>
                    {names[r.type]} · vence el {date(r.expiresAt)}
                  </p>
                ))
              : "Sin recompensas vigentes"}
          </div>
          <Link
            prefetch={false}
            className={button}
            href={"/staff/customers/" + m.customer}
          >
            Ver perfil ↗
          </Link>
        </article>
      ))}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-4">
          {current > 1 && (
            <Link
              className={button}
              href={"?tab=members&" + query + "&page=" + (current - 1)}
            >
              Anterior
            </Link>
          )}
          {current} / {pages}
          {current < pages && (
            <Link
              className={button}
              href={"?tab=members&" + query + "&page=" + (current + 1)}
            >
              Siguiente
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (session?.user?.role !== "OWNER") redirect("/login");
  const params = await searchParams,
    tab = tabs.find(([key]) => params.tab === key)?.[0] ?? "summary",
    range = resolveRewardsReportingPeriod(params),
    now = new Date();
  const q = typeof params.q === "string" ? params.q.slice(0, 80) : "",
    filter = segment(params.filter),
    page = Math.max(1, Math.trunc(Number(params.page)) || 1);
  const period = new URLSearchParams({
    period: range.period,
    from: range.startDate,
    to: range.endDate,
  }).toString();
  const data = await prisma.$transaction(
    async (tx) => {
      const p = await tx.loyaltyProgram.findUnique({ where: { id: 1 } });
      if (!p) return null;
      const people = ["members", "summary", "retention"].includes(tab)
        ? await directory(
            tx,
            p,
            now,
            tab === "members" ? q : "",
            tab === "members" ? filter : "all",
          )
        : [];
      const comparison = tab === "summary" ? await comparisons(tx, now) : null;
      const messages =
        tab === "ops"
          ? await tx.loyaltyNotification.groupBy({
              by: ["status"],
              where: {
                channel: "WHATSAPP",
                createdAt: {
                  gte: range.start,
                  lt: range.endExclusive,
                  lte: now,
                },
              },
              _count: { _all: true },
            })
          : [];
      const summary = ["members", "settings"].includes(tab)
        ? null
        : await loadOwnerRewardsSummary(tx, range, now, tab);
      return { p, people, comparison, messages, summary };
    },
    { isolationLevel: "RepeatableRead", timeout: 15000 },
  );
  if (!data)
    return (
      <main className={panel}>
        Programa sin configurar.{" "}
        <Link href="/admin/rewards/settings">Ver configuración</Link>
      </main>
    );
  const { p, people, comparison, messages, summary: s } = data;
  const blockers = getRewardsLaunchBlockers(p, now);
  const active = people.filter((m) => !m.flags.paused);
  const total = (key: Segment) => people.filter((m) => m.flags[key]).length;
  const list = (key: Segment) => "?tab=members&filter=" + key;
  const notes = "/admin/rewards/notifications?channel=WHATSAPP&" + period;
  const status =
    p.status === "DRAFT"
      ? "Borrador"
      : p.status === "ACTIVE"
        ? "Activo"
        : "En pausa";
  return (
    <main className="min-h-screen bg-neutral-100 px-3 py-5 text-neutral-900 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <InternalHeader userRole="OWNER" userName={session.user.name} />
        <AdminNav userRole="OWNER" />
        <header className="flex items-center justify-between rounded-2xl bg-[#183f32] p-5 text-white sm:px-7">
          <div>
            <p className="text-xs uppercase tracking-[.2em] text-[#e9d299]">
              Fidelización · {status}
            </p>
            <h1 className="mt-1 text-3xl font-bold">TEFF Rewards</h1>
            <p className="mt-1 text-sm text-white/85">
              {p.status === "DRAFT"
                ? "Lanzamiento previsto para el 2 de enero de 2027"
                : date(now)}{" "}
              ·{" "}
              <Link
                className="underline underline-offset-4"
                href="?tab=settings"
              >
                {p.status === "DRAFT" && blockers.length
                  ? blockers.length + " pendientes"
                  : "Ver configuración"}
              </Link>
            </p>
          </div>
          <Image
            src="/images/brand/teff-emblem-gold.png"
            width={66}
            height={66}
            alt=""
            className="w-14 sm:w-16"
          />
        </header>
        <nav
          aria-label="Secciones de Rewards"
          className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7"
        >
          {tabs.map(([key, label, Icon]) => (
            <Link
              key={key}
              prefetch={false}
              aria-current={key === tab ? "page" : undefined}
              className={key === tab ? selected : button}
              href={"?tab=" + key + "&" + period}
            >
              <Icon size={16} />
              {label}
            </Link>
          ))}
        </nav>
        {!["members", "settings"].includes(tab) && (
          <section className={panel + " flex flex-wrap items-center gap-2"}>
            {[
              ["today", "Hoy"],
              ["week", "Esta semana"],
              ["month", "Este mes"],
            ].map(([key, label]) => (
              <Link
                prefetch={false}
                key={key}
                className={range.period === key ? selected : button}
                href={"?tab=" + tab + "&period=" + key}
              >
                {label}
              </Link>
            ))}
            <details key={period} className="group open:w-full">
              <summary
                className={
                  (range.period === "custom" ? selected : button) +
                  " cursor-pointer"
                }
              >
                Rango ▾
              </summary>
              <form className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="tab" value={tab} />
                <input type="hidden" name="period" value="custom" />
                {["from", "to"].map((name, i) => (
                  <label key={name} className="text-sm">
                    {i ? "Hasta" : "Desde"}
                    <input
                      required
                      name={name}
                      type="date"
                      max={getLoyaltyLocalDate(now)}
                      defaultValue={i ? range.endDate : range.startDate}
                      className="block rounded-xl border p-2"
                    />
                  </label>
                ))}
                <button className={selected}>Aplicar</button>
              </form>
            </details>
            <span className="text-sm text-neutral-600 sm:ml-auto">
              {range.startDate} — {range.endDate}
            </span>
            {params.period === "custom" && range.period !== "custom" && (
              <p role="alert" className="w-full text-amber-800">
                Rango inválido. Se muestra el mes actual. Elige hasta 366 días
                en los últimos dos años.
              </p>
            )}
          </section>
        )}
        {s && !s.available && <p role="alert">{s.message}</p>}
        {tab === "summary" && s?.available && comparison && (
          <>
            <Cards
              rows={[
                ["Nuevos miembros", s.membership.newMembers],
                ["Visitas válidas", s.activity.qualifyingVisits],
                ["Sellos ganados", s.activity.stampsEarned],
                ["Redenciones", s.activity.rewardsRedeemed],
              ]}
            />
            <h2 className="text-lg font-bold">Estado actual</h2>
            <Cards
              rows={[
                ["Miembros activos", active.length, list("active")],
                ["Recompensas vigentes", s.outstanding.recordedRewards],
                ["A un sello", total("near"), list("near")],
                [
                  "Casos pendientes",
                  s.administration.pendingReviewCases,
                  "/admin/rewards/reviews",
                ],
              ]}
            />
            <div className="grid gap-4 md:grid-cols-2">
              <section className={panel}>
                <h2 className="font-bold">Vencimientos próximos</h2>
                <p className="mb-2 text-sm text-neutral-600">
                  Recompensas vigentes · plazos acumulativos
                </p>
                {(["week", "half", "month"] as const).map((key) => (
                  <Link
                    prefetch={false}
                    key={key}
                    className="flex justify-between border-b border-neutral-100 py-3 font-semibold text-[#20563f] hover:underline"
                    href={list(key)}
                  >
                    {filters[key]}
                    <span>{active.reduce((a, m) => a + m[key], 0)} ↗</span>
                  </Link>
                ))}
              </section>
              <section className={panel}>
                <h2 className="font-bold">Comparación mensual</h2>
                <p className="text-sm text-neutral-600">
                  Mes en curso frente al mismo tramo del mes anterior
                </p>
                <div className="mt-3 grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-3 text-right text-sm">
                  <span />
                  <b>Anterior</b>
                  <b>Actual</b>
                  {["Inscripciones", "Visitas válidas", "Redenciones"].map(
                    (label, i) => (
                      <div key={label} className="contents">
                        <span className="text-left">{label}</span>
                        <span>{comparison[1][i]}</span>
                        <b className="text-[#20563f]">{comparison[0][i]}</b>
                      </div>
                    ),
                  )}
                </div>
              </section>
            </div>
            <h2 className="text-lg font-bold">Wallet · miembros activos</h2>
            <Cards
              rows={[
                ["Con pase activo", total("wallet"), list("wallet")],
                ["Pase Apple", active.filter((m) => m.apple).length],
                [
                  "Apple con dispositivo registrado",
                  active.filter((m) => m.registered).length,
                ],
                ["Pase Google", active.filter((m) => m.google).length],
              ]}
            />
            <p className="text-sm text-neutral-600">
              Un miembro puede tener ambos pases. Generar un pase no confirma su
              instalación.
            </p>
          </>
        )}
        {tab === "members" && (
          <Members
            key={q + ":" + filter}
            rows={people}
            q={q}
            filter={filter}
            page={page}
            goal={p.stampsRequired}
          />
        )}
        {tab === "retention" && s?.available && s.analytics && (
          <>
            <h2 className="font-bold">Miembros activos hoy</h2>
            <Cards
              rows={(["new", "repeat", "risk", "near"] as const).map((k) => [
                filters[k],
                total(k),
                list(k),
              ])}
            />
            <RewardsAnalytics analytics={s.analytics} />
          </>
        )}
        {tab === "campaigns" && s?.available && s.campaigns && s.analytics && (
          <>
            <h2 className="font-bold">Recompensas emitidas en el período</h2>
            <Cards
              rows={[
                ["Bienvenida", s.activity.welcomeRewardsIssued],
                ["Por sellos", s.activity.milestoneRewardsIssued],
                ["Cumpleaños", s.activity.birthdayRewardsIssued],
                ["Referidos", s.activity.referralRewardsIssued],
              ]}
            />
            <RewardsCampaigns
              campaigns={s.campaigns}
              birthday={s.analytics.utilization.birthday}
            />
          </>
        )}
        {tab === "finance" && s?.available && s.financials && (
          <>
            <Cards
              rows={[
                ["Venta elegible", money(s.financial.eligibleSubtotal)],
                ["Descuentos", money(s.financial.discountsGranted)],
                ["Venta neta elegible", money(s.financial.finalEligibleAmount)],
                [
                  "Tope potencial vigente",
                  money(s.outstanding.maximumPotentialDiscount),
                ],
              ]}
            />
            <Simulator
              plans={[
                {
                  minimumPurchase: p.welcomeMinimumPurchase,
                  maximumDiscount: p.welcomeMaximumDiscount,
                  discountPercent: p.welcomeDiscountPercent,
                  protectTechnicianCommissions: false,
                },
                {
                  minimumPurchase: p.rewardMinimumPurchase,
                  maximumDiscount: p.rewardMaximumDiscount,
                  discountPercent: p.rewardDiscountPercent,
                  protectTechnicianCommissions: p.protectTechnicianCommissions,
                },
              ]}
            />
            <RewardsFinancials
              financials={s.financials}
              recorded={s.financial}
            />
          </>
        )}
        {tab === "ops" && s?.available && (
          <>
            <section className={panel + " space-y-4"}>
              <h2 className="text-lg font-bold">
                WhatsApp · estado actual de mensajes creados en el período
              </h2>
              <Cards
                rows={Object.entries(notificationStatusLabels).map(
                  ([key, label]) => [
                    label,
                    messages.find((m) => m.status === key)?._count._all ?? 0,
                    notes + "&status=" + key,
                  ],
                )}
              />
            </section>
            <div className="flex flex-wrap gap-3">
              <Link className={selected} href="/admin/rewards/reviews">
                Revisar casos ({s.administration.pendingReviewCases})
              </Link>
              <Link className={button} href="/admin/rewards/notifications">
                Todas las notificaciones
              </Link>
              <Link className={button} href="/admin/rewards/audit">
                Auditoría
              </Link>
            </div>
          </>
        )}
        {tab === "settings" && (
          <section className={panel + " space-y-4"}>
            <h2 className="text-xl font-bold">
              Preparación del lanzamiento · {status}
            </h2>
            <p>
              Se verifican acceso, cobro, clave y documentos. En producción
              también se validan la fecha y la configuración de WhatsApp.
            </p>
            {blockers.length ? (
              blockers.map((b) => (
                <p
                  key={b}
                  className="rounded-xl bg-amber-50 p-3 text-amber-900"
                >
                  Pendiente · {b}
                </p>
              ))
            ) : (
              <p>✓ Sin bloqueos de lanzamiento en este entorno.</p>
            )}
            <Cards
              rows={[
                ["Compra mínima por sello", money(p.minimumQualifyingPurchase)],
                ["Sellos requeridos", p.stampsRequired],
                ["Bienvenida", p.welcomeDiscountPercent + "%"],
                ["Por sellos", p.rewardDiscountPercent + "%"],
              ]}
            />
            <Link className={selected} href="/admin/rewards/settings">
              Administrar reglas y estado ↗
            </Link>
          </section>
        )}
      </div>
    </main>
  );
}
