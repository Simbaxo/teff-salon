import Link from "next/link";
import Image from "next/image";

import { redirect } from "next/navigation";
import RewardsAnalytics from "./RewardsAnalytics";
import RewardsCampaigns from "./RewardsCampaigns";
import RewardsFinancials from "./RewardsFinancials";
import RewardsAdministration from "./RewardsAdministration";

import { isLoyaltyAuthEnabled } from "@/lib/loyalty/auth-enabled";

import {
  Users,
  UserPlus,
  Gift,
  CheckCircle,
  CalendarCheck,
  Clock,
  Wallet,
  RefreshCw,
} from "lucide-react";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import { Prisma } from "@/generated/prisma/client";

import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";

import {
  resolveRewardsReportingPeriod,
  type RewardsReportingPeriod,
} from "@/lib/loyalty/owner-reporting-period";

import { loadOwnerRewardsSummary } from "@/lib/loyalty/owner-rewards-summary";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    period?: string | string[];
    from?: string | string[];
    to?: string | string[];
  }>;
};

function money(value: number) {
  return `$${value.toLocaleString("es-CO")}`;
}

function number(value: number) {
  return value.toLocaleString("es-CO");
}

function calendarDate(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

const periods: {
  value: RewardsReportingPeriod;
  label: string;
}[] = [
  { value: "today", label: "Hoy" },
  { value: "week", label: "Esta semana" },
  { value: "month", label: "Este mes" },
  { value: "custom", label: "Rango" },
];

export default async function OwnerRewardsPage({ searchParams }: Props) {
  const session = await auth();

  // Financial analytics and administrative
  // controls are strictly OWNER-only.

  if (!session?.user || session.user.role !== "OWNER") {
    redirect("/login");
  }

  const params = await searchParams;

  const range = resolveRewardsReportingPeriod(params);

  const summary = await prisma.$transaction(
    (tx) => loadOwnerRewardsSummary(tx, range),
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,

      maxWait: 5000,
      timeout: 10000,
    },
  );

  return (
    <main className="min-h-screen bg-neutral-100 px-4 py-6 text-neutral-900 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <InternalHeader
          userRole={session.user.role}
          userName={session.user.name}
        />

        <AdminNav userRole={session.user.role} />

        <header className="rounded-2xl bg-[#254F3B] p-5 text-white sm:p-7">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs tracking-[0.16em] text-[#E8D3A0]">
                ADMINISTRACIÓN DEL PROGRAMA
              </p>

              <h1 className="mt-2 text-3xl font-semibold text-[#E8D3A0] sm:text-4xl">
                TEFF Rewards
              </h1>

              <p className="mt-2 text-sm text-white/80">
                Fidelización, crecimiento y rentabilidad.
              </p>
            </div>

            <Image
              src="/images/brand/teff-emblem-gold.png"
              alt=""
              width={76}
              height={76}
              className="h-14 w-14 shrink-0 object-contain sm:h-20 sm:w-20"
            />
          </div>

          {summary.available && (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <span className="rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-medium text-white">
                {summary.program.status === "ACTIVE"
                  ? "Programa activo"
                  : summary.program.status === "PAUSED"
                    ? "Programa pausado"
                    : "Programa en borrador"}
              </span>

              <span className="text-xs text-white/70">
                Versión {summary.program.version}
              </span>
            </div>
          )}
        </header>

        {!summary.available ? (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
            <h2 className="font-semibold">Programa no configurado</h2>

            <p className="mt-2 text-sm">{summary.message}</p>

            <p className="mt-2 text-xs">
              No se realizaron cambios en la configuración.
            </p>
          </section>
        ) : (
          <>
            <RewardsAdministration
              pendingReviewCases={summary.administration.pendingReviewCases}
              membershipDirectoryEnabled={
                isLoyaltyAuthEnabled() && summary.program.status !== "DRAFT"
              }
            />
            {/* Reporting period */}

            <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-[#254F3B]">
                    Período del reporte
                  </h2>

                  <p className="mt-1 text-xs text-neutral-600">
                    {calendarDate(range.startDate)}
                    {" — "}
                    {calendarDate(range.endDate)}
                  </p>
                </div>

                <Link
                  href={`/admin/rewards?${new URLSearchParams({
                    period: range.period,
                    ...(range.period === "custom"
                      ? {
                          from: range.startDate,
                          to: range.endDate,
                        }
                      : {}),
                  })}`}
                  prefetch={false}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-[#254F3B]"
                >
                  <RefreshCw size={15} />
                  Actualizar
                </Link>
              </div>

              <div className="flex flex-wrap gap-2">
                {periods
                  .filter((item) => item.value !== "custom")
                  .map((item) => (
                    <Link
                      key={item.value}
                      href={`/admin/rewards?period=${item.value}`}
                      prefetch={false}
                      className={`rounded-full px-4 py-2 text-sm font-medium ${
                        range.period === item.value
                          ? "bg-[#254F3B] text-white"
                          : "bg-[#F0F2E9] text-[#254F3B]"
                      }`}
                    >
                      {item.label}
                    </Link>
                  ))}
              </div>

              <details
                open={range.period === "custom"}
                className="rounded-xl border border-neutral-200 p-3"
              >
                <summary className="cursor-pointer text-sm font-medium text-[#254F3B]">
                  Rango personalizado
                </summary>

                <form
                  action="/admin/rewards"
                  method="get"
                  className="mt-4 grid gap-3 sm:grid-cols-2"
                >
                  <input type="hidden" name="period" value="custom" />

                  <label className="space-y-1 text-xs font-medium">
                    <span>Desde</span>

                    <input
                      type="date"
                      name="from"
                      defaultValue={range.startDate}
                      required
                      className="min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm"
                    />
                  </label>

                  <label className="space-y-1 text-xs font-medium">
                    <span>Hasta</span>

                    <input
                      type="date"
                      name="to"
                      defaultValue={range.endDate}
                      required
                      className="min-h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm"
                    />
                  </label>

                  <button
                    type="submit"
                    className="min-h-11 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white sm:col-span-2"
                  >
                    Aplicar rango
                  </button>
                </form>
              </details>
            </section>

            {/* Main program metrics */}

            <section className="space-y-4">
              <h2 className="text-xl font-semibold">Resumen del programa</h2>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  {
                    label: "Miembros activos",
                    value: summary.membership.activeMembers,
                    note: "Estado actual",
                    Icon: Users,
                  },
                  {
                    label: "Nuevas inscripciones",
                    value: summary.membership.newMembers,
                    note: "Durante el período",
                    Icon: UserPlus,
                  },
                  {
                    label: "Sellos acumulados",
                    value: summary.activity.stampsEarned,
                    note: "Durante el período",
                    Icon: null,
                  },
                  {
                    label: "Recompensas emitidas",
                    value: summary.activity.totalRewardsIssued,
                    note: "Durante el período",
                    Icon: Gift,
                  },
                  {
                    label: "Recompensas utilizadas",
                    value: summary.activity.rewardsRedeemed,
                    note: "Redenciones completadas sin devolución",
                    Icon: CheckCircle,
                  },
                  {
                    label: "Compras elegibles",
                    value: summary.activity.qualifyingVisits,
                    note: "Visitas calificadas",
                    Icon: CalendarCheck,
                  },
                ].map((item) => (
                  <article
                    key={item.label}
                    className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5"
                  >
                    {item.Icon ? (
                      <item.Icon size={24} className="text-[#254F3B]" />
                    ) : (
                      <Image
                        src="/images/brand/teff-emblem.png"
                        alt=""
                        width={24}
                        height={24}
                      />
                    )}

                    <p className="mt-3 text-xs leading-relaxed text-neutral-600 sm:text-sm">
                      {item.label}
                    </p>

                    <p className="mt-2 text-2xl font-semibold text-[#254F3B] sm:text-3xl">
                      {number(item.value)}
                    </p>

                    <p className="mt-2 text-xs text-neutral-500">{item.note}</p>
                  </article>
                ))}
              </div>
            </section>

            <RewardsCampaigns
              campaigns={summary.campaigns}
              birthday={summary.analytics.utilization.birthday}
            />

            <RewardsAnalytics analytics={summary.analytics} />

            {/* Reward issuance breakdown */}

            <section className="rounded-2xl border border-neutral-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-[#254F3B]">
                Recompensas emitidas
              </h2>

              <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  ["Bienvenida", summary.activity.welcomeRewardsIssued],
                  ["Fidelidad", summary.activity.milestoneRewardsIssued],
                  ["Cumpleaños", summary.activity.birthdayRewardsIssued],
                  ["Referidos", summary.activity.referralRewardsIssued],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-[#F0F2E9] p-4 text-[#254F3B]">
                    <p className="text-sm">{label}</p>
                    <p className="mt-1 text-2xl font-semibold">{value.toLocaleString("es-CO")}</p>
                  </div>
                ))}
              </div>
            </section>

            <RewardsFinancials
              financials={summary.financials}
              recorded={summary.financial}
            />

            {/* Preliminary outstanding exposure */}

            <section className="rounded-2xl border border-neutral-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-[#254F3B]">
                Beneficios pendientes
              </h2>

              <p className="mt-1 text-xs text-neutral-500">
                Estado actual, independiente del período.
              </p>

              <div className="mt-5 space-y-4 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-600">
                    Recompensas vigentes registradas
                  </span>

                  <span className="font-semibold">
                    {summary.outstanding.recordedRewards}
                  </span>
                </div>

                <div className="flex justify-between gap-3">
                  <span className="text-neutral-600">
                    Descuento máximo potencial
                  </span>

                  <span className="font-semibold">
                    {money(summary.outstanding.maximumPotentialDiscount)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-xl bg-[#F3EBDD] p-3 text-[#806330]">
                  <span className="flex items-center gap-2">
                    <Clock size={18} className="shrink-0" />
                    Vencen en los próximos 7 días
                  </span>

                  <span className="font-semibold">
                    {summary.outstanding.expiringRewards}
                  </span>
                </div>
              </div>

              <p className="mt-4 text-xs leading-relaxed text-neutral-500">
                Estimación máxima basada en registros vigentes de miembros
                activos. No es un gasto realizado ni una garantía de
                elegibilidad.
              </p>
            </section>

            {/* Program membership directory */}

            <section className="rounded-2xl border border-neutral-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-[#254F3B]">
                Membresías
              </h2>

              <div className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between">
                  <span>Total de miembros</span>

                  <span className="font-semibold">
                    {summary.membership.totalMembers}
                  </span>
                </div>

                <div className="flex justify-between">
                  <span>Miembros activos</span>

                  <span className="font-semibold text-[#254F3B]">
                    {summary.membership.activeMembers}
                  </span>
                </div>

                <div className="flex justify-between">
                  <span>Miembros suspendidos</span>

                  <span className="font-semibold">
                    {summary.membership.suspendedMembers}
                  </span>
                </div>
              </div>

              <Link
                href="/staff/customers?filter=members"
                prefetch={false}
                className="mt-5 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white"
              >
                <Users size={18} />
                Consultar miembros
              </Link>
            </section>

            <footer className="pb-4 text-center text-xs text-neutral-500">
              Última consulta:{" "}
              {new Intl.DateTimeFormat("es-CO", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "America/Bogota",
              }).format(summary.calculatedAt)}
            </footer>
          </>
        )}
      </div>
    </main>
  );
}
