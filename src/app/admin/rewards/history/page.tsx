import Link from "next/link";
import Image from "next/image";

import { redirect } from "next/navigation";

import {
  ArrowLeft,
  CalendarDays,
  Users,
  Receipt,
  Flower,
  Gift,
  ShieldCheck,
  AlertTriangle,
  LockKeyhole,
} from "lucide-react";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import { Prisma } from "@/generated/prisma/client";

import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";

import { getTeffToday, addTeffDays, getTeffDayStart } from "@/lib/datetime";

import { isValidLoyaltyCalendarDate } from "@/lib/loyalty/dates";

import { loadLoyaltyProgram } from "@/lib/loyalty/program-repository";

import { loadOwnerHistoricalPreview } from "@/lib/loyalty/owner-historical-preview";

import HistoricalApprovalControls from "./HistoricalApprovalControls";

import ApprovedHistoricalImport from "./ApprovedHistoricalImport";

import { loadOwnerHistoricalImportSummary } from "@/lib/loyalty/owner-historical-import-summary";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    launch?: string;
    preview?: string;
    replace?: string;
  }>;
};

const skipLabels: Record<string, string> = {
  INVALID_SALE_ID: "Venta no válida",
  NO_APPOINTMENTS: "Sin citas asociadas",
  SALE_NOT_COMPLETED: "Venta no completada",
  CUSTOMER_NOT_IDENTIFIED: "Cliente no identificado",
  AMBIGUOUS_CUSTOMER_ATTRIBUTION: "Asignación de cliente ambigua",
  AMBIGUOUS_VISIT_DATE: "Fechas de visita inconsistentes",
  INVALID_VISIT_DATE: "Fecha de visita no válida",
  INVALID_FINANCIAL_AMOUNT: "Valores financieros inconsistentes",
  NO_ELIGIBLE_ITEMS: "Sin servicios elegibles",
  UNSUPPORTED_ITEM_TYPE: "Tipo de artículo no admitido",
  PAYMENT_MISMATCH: "Los pagos no coinciden con la venta",
  UNEXPECTED_LOYALTY_REDEMPTION: "Redención de fidelidad existente",
  ALREADY_CREDITED: "Venta previamente acreditada",
  PENDING_ADMINISTRATIVE_REVIEW: "Revisión administrativa pendiente",
  CORRECTED_PURCHASE: "Compra corregida",
  OUTSIDE_HISTORICAL_WINDOW: "Fuera del período histórico",
  DUPLICATE_SALE: "Venta duplicada",
  DAILY_STAMP_LIMIT: "Límite diario de sellos",
  MINIMUM_PURCHASE_NOT_MET: "Compra mínima no alcanzada",
};

function money(value: number) {
  return `$${value.toLocaleString("es-CO")}`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function Metric({
  label,
  value,
  Icon,
}: {
  label: string;
  value: string | number;
  Icon: typeof Users;
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
      <Icon size={23} className="text-[#254F3B]" />

      <p className="mt-3 text-xs text-neutral-500 sm:text-sm">{label}</p>

      <p className="mt-2 break-words text-2xl font-semibold text-[#254F3B] sm:text-3xl">
        {value}
      </p>
    </div>
  );
}

export default async function HistoricalImportPage({ searchParams }: Props) {
  const session = await auth();

  if (session?.user?.role !== "OWNER") {
    redirect("/login");
  }

  const actorUserId = Number(session.user.id);

  if (
    !Number.isSafeInteger(actorUserId) ||
    actorUserId <= 0 ||
    actorUserId > 2_147_483_647
  ) {
    redirect("/login");
  }

  const actor = await prisma.user.findUnique({
    where: {
      id: actorUserId,
    },

    select: {
      active: true,
      role: true,
    },
  });

  if (!actor || !actor.active || actor.role !== "OWNER") {
    redirect("/login");
  }

  const params = await searchParams;

  const today = getTeffToday();

  const requestedLaunch = params.launch;

  const validLaunch =
    typeof requestedLaunch === "string" &&
    isValidLoyaltyCalendarDate(requestedLaunch) &&
    requestedLaunch >= today &&
    requestedLaunch <= addTeffDays(today, 365);

  const launchDate = validLaunch ? requestedLaunch : addTeffDays(today, 1);

  const configuration = await prisma.$transaction((tx) =>
    loadLoyaltyProgram(tx, "SHARED"),
  );

  const program = configuration.success ? configuration.data : null;

  const approvedImport = await prisma.$transaction(
    (tx) => loadOwnerHistoricalImportSummary(tx, actorUserId),
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    },
  );

  const replacementAvailable =
    program?.status === "DRAFT" &&
    program.launchedAt === null &&
    program.historicalImportedAt !== null &&
    approvedImport !== null &&
    approvedImport.summary.reconciled &&
    approvedImport.credits.every(
      (credit) =>
        credit.status === "PENDING" || credit.status === "REQUIRES_REVIEW",
    );

  const replacementMode =
    replacementAvailable &&
    approvedImport !== null &&
    typeof params.replace === "string" &&
    params.replace === String(approvedImport.batch.id);

  const canPreview =
    program?.status === "DRAFT" &&
    ((!approvedImport && program.historicalImportedAt === null) ||
      replacementMode);

  const lookbackDays = program?.historicalLookbackDays ?? 30;

  const windowStart = addTeffDays(launchDate, -lookbackDays);

  const windowLastDay = addTeffDays(launchDate, -1);

  const claimDate = addTeffDays(launchDate, 90);

  let previewError = "";

  let result: Awaited<ReturnType<typeof loadOwnerHistoricalPreview>> | null =
    null;

  // Only retrieve historical sales when the OWNER
  // explicitly requests a preview.

  if (params.preview === "1" && canPreview) {
    if (!validLaunch) {
      previewError = "Selecciona una fecha de lanzamiento válida.";
    } else {
      try {
        result = await prisma.$transaction(
          (tx) =>
            loadOwnerHistoricalPreview(tx, {
              actorUserId,

              plannedLaunchAt: getTeffDayStart(launchDate),
              replacementImportId: replacementMode
                ? approvedImport?.batch.id
                : undefined,
            }),

          {
            isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,

            maxWait: 5000,
            timeout: 15000,
          },
        );

        if (!result.success) {
          previewError = result.message;
        }
      } catch (error) {
        console.error(
          "TEFF historical preview:",
          error instanceof Error ? error.name : "Unknown error",
        );

        previewError = "No se pudo generar la vista previa.";
      }
    }
  }

  const preview = result?.success ? result.data : null;

  let localApprovalAvailable = false;

  try {
    const url = new URL(process.env.DATABASE_URL ?? "");

    localApprovalAvailable =
      process.env.NODE_ENV === "development" &&
      url.protocol === "postgresql:" &&
      url.hostname === "127.0.0.1" &&
      url.port === "5433" &&
      url.username === "teff_local" &&
      url.pathname === "/teff_rewards_history_test" &&
      process.env.TEFF_LOYALTY_PUBLIC_ORIGIN === "http://localhost:3103";
  } catch {
    localApprovalAvailable = false;
  }

  const eligiblePercent =
    preview && preview.summary.salesEvaluated > 0
      ? (preview.summary.qualifyingCredits / preview.summary.salesEvaluated) *
        100
      : 0;

  return (
    <main className="min-h-screen bg-neutral-100 px-4 py-6 text-neutral-900 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <InternalHeader
          userRole={session.user.role}
          userName={session.user.name}
        />

        <AdminNav userRole={session.user.role} />

        <Link
          href="/admin/rewards"
          prefetch={false}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#254F3B]"
        >
          <ArrowLeft size={18} />
          Volver a TEFF Rewards
        </Link>

        <header className="rounded-2xl bg-[#254F3B] p-5 text-white sm:p-7">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs tracking-[0.14em] text-[#E8D3A0]">
                TEFF REWARDS · ADMINISTRACIÓN
              </p>

              <h1 className="mt-2 text-3xl font-semibold text-[#E8D3A0] sm:text-4xl">
                Importación histórica
              </h1>

              <p className="mt-2 text-sm leading-relaxed text-white/80">
                Reconoce la fidelidad de tus clientes antes del lanzamiento.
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
        </header>

        {approvedImport && !replacementMode ? (
          <ApprovedHistoricalImport
            replacementAvailable={replacementAvailable}
            key={approvedImport.batch.id}
            data={approvedImport}
          />
        ) : (
          <>
            {replacementMode && approvedImport && (
              <section className="space-y-3 rounded-xl border border-[#E8D3A0] bg-[#FAF6EC] p-4 text-[#806330]">
                <div className="flex items-center gap-3">
                  <AlertTriangle size={22} />

                  <h2 className="text-sm font-semibold">
                    Modificar fecha de lanzamiento
                  </h2>
                </div>

                <p className="text-sm leading-relaxed">
                  La importación #{approvedImport.batch.id} permanecerá aprobada
                  hasta que se confirme correctamente una nueva importación.
                </p>

                <Link
                  href="/admin/rewards/history"
                  prefetch={false}
                  className="inline-block text-sm font-medium underline"
                >
                  Cancelar modificación
                </Link>
              </section>
            )}
            {!canPreview && (
              <section className="flex items-start gap-3 rounded-xl border border-[#E8D3A0] bg-[#FAF6EC] p-4 text-[#806330]">
                <LockKeyhole size={22} className="shrink-0" />

                <div>
                  <p className="text-sm font-semibold">Importación protegida</p>

                  <p className="mt-2 text-sm leading-relaxed">
                    {!program
                      ? "La configuración del programa no está disponible."
                      : program.status !== "DRAFT"
                        ? "La importación histórica debe prepararse antes de activar el programa."
                        : "Ya existe una importación histórica registrada."}
                  </p>
                </div>
              </section>
            )}

            {/* Historical window */}

            <section className="space-y-5 rounded-2xl border border-neutral-200 bg-white p-5">
              <div className="flex items-center gap-3">
                <CalendarDays size={23} className="text-[#254F3B]" />

                <h2 className="text-lg font-semibold text-[#254F3B]">
                  Período de importación
                </h2>
              </div>

              <form
                action="/admin/rewards/history"
                method="get"
                className="space-y-4"
              >
                <input type="hidden" name="preview" value="1" />

                {replacementMode && approvedImport && (
                  <input
                    type="hidden"
                    name="replace"
                    value={approvedImport.batch.id}
                  />
                )}

                <label className="block space-y-2">
                  <span className="text-sm font-medium text-neutral-700">
                    Fecha prevista de lanzamiento
                  </span>

                  <input
                    type="date"
                    name="launch"
                    defaultValue={launchDate}
                    min={today}
                    max={addTeffDays(today, 365)}
                    disabled={!canPreview}
                    required
                    className="min-h-12 w-full rounded-xl border border-neutral-300 bg-white px-4 text-sm outline-none focus:border-[#254F3B] disabled:opacity-50 sm:max-w-sm"
                  />
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl bg-[#F0F2E9] p-4">
                    <p className="text-xs text-neutral-600">
                      Período histórico
                    </p>

                    <p className="mt-2 text-sm font-semibold text-[#254F3B]">
                      {formatDate(windowStart)}
                      {" — "}
                      {formatDate(windowLastDay)}
                    </p>

                    <p className="mt-1 text-xs text-neutral-500">
                      {lookbackDays} días antes del lanzamiento
                    </p>
                  </div>

                  <div className="rounded-xl bg-[#F0F2E9] p-4">
                    <p className="text-xs text-neutral-600">
                      Fecha límite para inscripción
                    </p>

                    <p className="mt-2 text-sm font-semibold text-[#254F3B]">
                      {formatDate(claimDate)}
                    </p>

                    <p className="mt-1 text-xs text-neutral-500">
                      90 días desde el lanzamiento
                    </p>
                  </div>
                </div>

                {launchDate > today && (
                  <p className="text-xs leading-relaxed text-neutral-500">
                    La vista previa solo incluye compras registradas
                    actualmente. Deberá actualizarse antes de aprobar la
                    importación.
                  </p>
                )}

                <button
                  type="submit"
                  disabled={!canPreview}
                  className="min-h-12 w-full rounded-xl bg-[#254F3B] px-4 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Generar vista previa
                </button>
              </form>
            </section>

            {previewError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
              >
                {previewError}
              </div>
            )}

            {preview && (
              <>
                {/* Preview metrics */}

                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Metric
                    label="Ventas evaluadas"
                    value={preview.summary.salesEvaluated}
                    Icon={Receipt}
                  />

                  <Metric
                    label="Clientes elegibles"
                    value={preview.summary.eligibleCustomers}
                    Icon={Users}
                  />

                  <Metric
                    label="Sellos históricos"
                    value={preview.summary.qualifyingCredits}
                    Icon={Flower}
                  />

                  <Metric
                    label="Recompensas potenciales"
                    value={preview.summary.potentialRewards}
                    Icon={Gift}
                  />
                </div>

                <section className="rounded-2xl border border-neutral-200 bg-white p-5">
                  <h2 className="font-semibold text-[#254F3B]">
                    Resultado de elegibilidad
                  </h2>

                  <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-neutral-100">
                    <div
                      className="bg-[#254F3B]"
                      style={{
                        width: `${eligiblePercent}%`,
                      }}
                    />

                    {preview.summary.salesEvaluated > 0 && (
                      <div
                        className="bg-[#C6A569]"
                        style={{
                          width: `${100 - eligiblePercent}%`,
                        }}
                      />
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap justify-between gap-3 text-xs text-neutral-500">
                    <span>
                      {preview.summary.qualifyingCredits}
                      {" créditos elegibles"}
                    </span>

                    <span>
                      {preview.summary.skippedSales}
                      {" ventas excluidas"}
                    </span>
                  </div>
                </section>

                {/* Eligible customers */}

                <section className="rounded-2xl border border-neutral-200 bg-white p-5">
                  <h2 className="text-lg font-semibold text-[#254F3B]">
                    Clientes elegibles
                  </h2>

                  {preview.customers.length === 0 ? (
                    <p className="mt-4 text-sm text-neutral-500">
                      No se encontraron compras históricas elegibles.
                    </p>
                  ) : (
                    <div className="mt-4 divide-y divide-neutral-100">
                      {preview.customers.slice(0, 20).map((customer) => (
                        <article
                          key={customer.customerId}
                          className="space-y-3 py-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <Link
                                href={`/staff/customers/${customer.customerId}`}
                                prefetch={false}
                                className="break-words text-sm font-semibold text-[#254F3B]"
                              >
                                {customer.customerName}
                              </Link>

                              <p className="mt-1 text-xs text-neutral-500">
                                {money(customer.totalQualifyingAmount)} COP en
                                compras elegibles
                              </p>
                            </div>

                            <span className="shrink-0 text-sm font-semibold text-[#254F3B]">
                              {customer.qualifyingVisits}
                              {customer.qualifyingVisits === 1
                                ? " sello"
                                : " sellos"}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {Array.from({
                              length: preview.policy.stampsRequired,
                            }).map((_, index) => (
                              <Flower
                                key={index}
                                size={25}
                                className={
                                  index < customer.remainingStamps
                                    ? "text-[#254F3B]"
                                    : "text-neutral-300"
                                }
                              />
                            ))}

                            {customer.potentialRewards > 0 && (
                              <span className="rounded-lg bg-[#F3EBDD] px-3 py-2 text-xs font-semibold text-[#806330]">
                                {customer.potentialRewards}
                                {customer.potentialRewards === 1
                                  ? " recompensa"
                                  : " recompensas"}
                              </span>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}

                  {preview.customers.length > 20 && (
                    <details className="mt-4 border-t border-neutral-200 pt-4">
                      <summary className="cursor-pointer text-sm font-medium text-[#254F3B]">
                        Ver otros {preview.customers.length - 20}
                        {" clientes"}
                      </summary>

                      <div className="mt-4 divide-y divide-neutral-100">
                        {preview.customers.slice(20).map((customer) => (
                          <div
                            key={customer.customerId}
                            className="flex justify-between gap-3 py-3 text-sm"
                          >
                            <span>{customer.customerName}</span>

                            <span className="shrink-0 font-medium text-[#254F3B]">
                              {customer.qualifyingVisits}
                              {customer.qualifyingVisits === 1
                                ? " sello"
                                : " sellos"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </section>

                {/* Financial exposure */}

                <section className="rounded-2xl border border-neutral-200 bg-white p-5">
                  <h2 className="font-semibold text-[#254F3B]">
                    Impacto financiero potencial
                  </h2>

                  <p className="mt-4 text-xs text-neutral-500">
                    Exposición máxima inicial
                  </p>

                  <p className="mt-2 text-3xl font-semibold text-[#254F3B]">
                    {money(preview.summary.maximumDiscountExposure)} COP
                  </p>

                  <p className="mt-2 text-sm text-neutral-600">
                    {preview.summary.potentialRewards}
                    {" recompensas potenciales × "}
                    {money(preview.policy.rewardMaximumDiscount)}
                  </p>

                  <p className="mt-3 text-xs leading-relaxed text-neutral-500">
                    No representa un gasto realizado. Los descuentos se
                    materializan cuando se utilizan las recompensas.
                  </p>
                </section>

                {/* Excluded purchases */}

                <section className="rounded-2xl border border-neutral-200 bg-white p-5">
                  <div className="flex items-center gap-3">
                    <AlertTriangle size={22} className="text-[#806330]" />

                    <h2 className="font-semibold text-[#254F3B]">
                      Ventas excluidas
                    </h2>
                  </div>

                  <p className="mt-3 text-sm text-neutral-600">
                    {preview.summary.skippedSales}
                    {" ventas excluidas · "}
                    {preview.summary.requiresReview}
                    {preview.summary.requiresReview === 1
                      ? " requiere revisión"
                      : " requieren revisión"}
                  </p>

                  {preview.skipped.length > 0 && (
                    <details className="mt-4">
                      <summary className="cursor-pointer text-sm font-medium text-[#254F3B]">
                        Consultar motivos de exclusión
                      </summary>

                      <div className="mt-4 divide-y divide-neutral-100">
                        {preview.skipped.map((entry) => (
                          <div
                            key={`${entry.saleId}:${entry.reason}`}
                            className="flex items-start justify-between gap-3 py-3 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="font-medium">
                                Venta #{entry.saleId}
                              </p>

                              <p className="mt-1 text-xs text-neutral-500">
                                {skipLabels[entry.reason] ?? entry.reason}
                              </p>
                            </div>

                            {entry.requiresOwnerReview && (
                              <span className="shrink-0 text-xs font-medium text-[#806330]">
                                Revisar
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </section>

                {/* Approval remains protected */}

                <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
                  <div className="flex items-start gap-3 rounded-xl bg-[#F0F2E9] p-4 text-[#254F3B]">
                    <ShieldCheck size={24} className="shrink-0" />

                    <div>
                      <p className="text-sm font-semibold">
                        Registros financieros protegidos
                      </p>

                      <p className="mt-2 text-xs leading-relaxed">
                        La vista previa no modifica ventas, comisiones, nóminas,
                        membresías ni recompensas.
                      </p>
                    </div>
                  </div>

                  <HistoricalApprovalControls
                    replacementImportId={preview.replacement?.id}
                    key={preview.previewHash}
                    programVersion={preview.programVersion}
                    launchDate={launchDate}
                    previewHash={preview.previewHash}
                    approvalAvailable={
                      localApprovalAvailable && launchDate === today
                    }
                    summary={preview.summary}
                  />
                </section>
              </>
            )}
          </>
        )}

        <footer className="pb-4 text-center text-xs text-neutral-500">
          Administración exclusiva del propietario.
        </footer>
      </div>
    </main>
  );
}
