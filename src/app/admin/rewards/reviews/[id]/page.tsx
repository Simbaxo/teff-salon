import Link from "next/link";
import Image from "next/image";

import { notFound, redirect } from "next/navigation";

import {
  ArrowLeft,
  ChevronRight,
  UserRound,
  Receipt,
  Gift,
  ShieldAlert,
  LockKeyhole,
  Clock,
  ClipboardList,
  CheckCircle,
} from "lucide-react";

import type { ReactNode } from "react";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import { Prisma } from "@/generated/prisma/client";

import InternalHeader from "@/components/InternalHeader";
import AdminNav from "@/components/AdminNav";

import { loadOwnerReviewDetail } from "@/lib/loyalty/owner-review-detail";

import {
  reviewTypeLabels,
  reviewStatusLabels,
  reviewStatusStyles,
} from "@/lib/loyalty/owner-review-labels";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{
    id: string;
  }>;
};

function money(value: number) {
  return `$${value.toLocaleString("es-CO")}`;
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(value);
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
}

const statusLabels: Record<string, string> = {
  ACTIVE: "Activo",
  SUSPENDED: "Suspendido",
  AVAILABLE: "Disponible",
  CONSUMED: "Utilizado",
  REDEEMED: "Utilizada",
  EXPIRED: "Vencido",
  REVERSED: "Revertido",
  REVOKED: "Revocada",
  COMPLETED: "Completada",
  REQUIRES_REVIEW: "Requiere revisión",
  PENDING: "Pendiente",
  RESOLVED: "Resuelto",
  DISMISSED: "Descartado",
};

function statusLabel(value: string) {
  return statusLabels[value] ?? value;
}

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-sm text-neutral-600">{label}</span>

      <span className="max-w-[60%] break-words text-right text-sm font-semibold text-neutral-900">
        {value}
      </span>
    </div>
  );
}

function DetailSection({
  title,
  Icon,
  children,
}: {
  title: string;
  Icon: typeof Receipt;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-5">
      <div className="flex items-center gap-3">
        <Icon size={23} className="shrink-0 text-[#254F3B]" />

        <h2 className="text-lg font-semibold text-[#254F3B]">{title}</h2>
      </div>

      <div className="mt-5 space-y-4">{children}</div>
    </section>
  );
}

export default async function OwnerReviewDetailPage({ params }: Props) {
  const session = await auth();

  // Authorization must precede all case queries.

  if (!session?.user || session.user.role !== "OWNER") {
    redirect("/login");
  }

  const { id } = await params;

  if (!/^[1-9]\d*$/.test(id)) {
    notFound();
  }

  const caseId = Number(id);

  if (!Number.isSafeInteger(caseId) || caseId > 2_147_483_647) {
    notFound();
  }

  const review = await prisma.$transaction(
    (tx) => loadOwnerReviewDetail(tx, caseId),

    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,

      maxWait: 5000,
      timeout: 10000,
    },
  );

  if (!review) {
    notFound();
  }

  const isPending = review.status === "PENDING";

  const rewardName =
    review.reward?.type === "WELCOME"
      ? "Recompensa de bienvenida"
      : review.reward?.type === "VISIT_MILESTONE"
        ? "Recompensa de fidelidad"
        : "Recompensa";

  return (
    <main className="min-h-screen bg-neutral-100 px-4 py-6 text-neutral-900 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <InternalHeader
          userRole={session.user.role}
          userName={session.user.name}
        />

        <AdminNav userRole={session.user.role} />

        <Link
          href="/admin/rewards/reviews"
          prefetch={false}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#254F3B]"
        >
          <ArrowLeft size={18} />
          Volver a casos de revisión
        </Link>

        {/* Branded case header */}

        <header className="rounded-2xl bg-[#254F3B] p-5 text-white sm:p-7">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs tracking-[0.14em] text-[#E8D3A0]">
                TEFF REWARDS · CASO #{review.id}
              </p>

              <h1 className="mt-2 break-words text-2xl font-semibold text-[#E8D3A0] sm:text-3xl">
                {reviewTypeLabels[review.type]}
              </h1>

              <p className="mt-3 text-sm text-white/80">
                {formatDate(review.createdAt)}
              </p>

              <span
                className={`mt-4 inline-flex rounded-full px-3 py-1.5 text-xs font-medium ${reviewStatusStyles[review.status]}`}
              >
                {reviewStatusLabels[review.status]}
              </span>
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

        {/* Affected customer */}

        <DetailSection title="Cliente afectado" Icon={UserRound}>
          {review.member ? (
            <Link
              href={`/staff/customers/${review.member.customer.id}`}
              prefetch={false}
              className="flex items-center gap-3 rounded-xl border border-neutral-200 p-4 hover:bg-[#F0F2E9]"
            >
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#E8EDE3] font-semibold text-[#254F3B]">
                {initials(review.member.customer.name)}
              </div>

              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">
                  {review.member.customer.name}
                </p>

                <p className="mt-1 text-xs text-neutral-500">
                  Membresía #{review.member.id}
                  {" · "}
                  {statusLabel(review.member.status)}
                </p>

                {review.member.customer.phone && (
                  <p className="mt-1 break-all text-sm text-neutral-600">
                    {review.member.customer.phone}
                  </p>
                )}
              </div>

              <ChevronRight size={20} className="shrink-0 text-[#254F3B]" />
            </Link>
          ) : (
            <p className="rounded-xl bg-[#FAF6EC] p-4 text-sm text-[#806330]">
              No se ha identificado de forma concluyente al cliente asociado con
              este caso.
            </p>
          )}
        </DetailSection>

        {/* Triggering sale */}

        <DetailSection title="Información de la venta" Icon={Receipt}>
          <DetailRow
            label="Venta que originó el caso"
            value={`#${review.sale.id}`}
          />

          <DetailRow
            label="Fecha de la venta"
            value={formatDate(review.sale.createdAt)}
          />

          <DetailRow
            label="Subtotal registrado"
            value={money(review.sale.subtotal)}
          />

          <DetailRow
            label="Descuento registrado"
            value={money(review.sale.discountTotal)}
          />

          <DetailRow
            label="Total final registrado"
            value={money(review.sale.finalTotal)}
          />

          <div className="space-y-4 border-t border-neutral-200 pt-4">
            <DetailRow
              label="Base de comisiones registrada"
              value={money(review.financials.commissionBase)}
            />

            <DetailRow
              label="Comisiones registradas"
              value={money(review.financials.commissionAmount)}
            />
          </div>

          <p className="text-xs leading-relaxed text-neutral-500">
            Estos valores corresponden a los registros actuales de la venta. No
            constituyen una confirmación independiente de un reembolso.
          </p>
        </DetailSection>

        {/* Correction context */}

        <DetailSection title="Contexto de la corrección" Icon={ClipboardList}>
          <DetailRow
            label="Importe elegible corregido"
            value={
              review.correction.correctedEligibleAmount === null
                ? "No disponible"
                : money(review.correction.correctedEligibleAmount)
            }
          />

          <DetailRow
            label="Reembolso total informado"
            value={
              review.correction.fullyRefunded === null
                ? "No disponible"
                : review.correction.fullyRefunded
                  ? "Sí"
                  : "No"
            }
          />

          <DetailRow
            label="Versión del programa"
            value={review.programVersion}
          />

          <p className="text-xs leading-relaxed text-neutral-500">
            Contexto registrado cuando se creó el caso. Requiere verificación
            antes de realizar ajustes financieros.
          </p>
        </DetailSection>

        {/* Affected benefits */}

        <DetailSection title="Beneficios afectados" Icon={Gift}>
          {!review.reward && !review.stamp && !review.redemption && (
            <p className="text-sm text-neutral-500">
              No hay beneficios individuales asociados a este caso.
            </p>
          )}

          {review.reward && (
            <div className="space-y-4 rounded-xl bg-[#F0F2E9] p-4">
              <h3 className="font-semibold text-[#254F3B]">{rewardName}</h3>

              <DetailRow label="Recompensa" value={`#${review.reward.id}`} />

              <DetailRow
                label="Estado registrado"
                value={statusLabel(review.reward.status)}
              />

              <DetailRow
                label="Descuento"
                value={`${review.reward.discountPercent}%`}
              />

              <DetailRow
                label="Descuento máximo"
                value={money(review.reward.maximumDiscount)}
              />

              <DetailRow
                label="Compra mínima"
                value={money(review.reward.minimumPurchase)}
              />

              <DetailRow
                label="Protección de comisiones"
                value={review.reward.protectTechnicianCommissions ? "Sí" : "No"}
              />

              <DetailRow
                label="Vencimiento"
                value={formatDate(review.reward.expiresAt)}
              />
            </div>
          )}

          {review.stamp && (
            <div className="space-y-4 rounded-xl border border-neutral-200 p-4">
              <div className="flex items-center gap-2">
                <Image
                  src="/images/brand/teff-emblem.png"
                  alt=""
                  width={23}
                  height={23}
                />

                <h3 className="font-semibold text-[#254F3B]">Sello afectado</h3>
              </div>

              <DetailRow label="Sello" value={`#${review.stamp.id}`} />

              <DetailRow
                label="Estado registrado"
                value={statusLabel(review.stamp.status)}
              />

              <DetailRow
                label="Fecha de la visita"
                value={review.stamp.visitDate}
              />

              <DetailRow
                label="Importe elegible"
                value={money(review.stamp.qualifyingAmount)}
              />

              <DetailRow
                label="Compra mínima original"
                value={money(review.stamp.minimumQualifyingPurchase)}
              />
            </div>
          )}

          {review.redemption && (
            <div className="space-y-4 rounded-xl border border-neutral-200 p-4">
              <h3 className="font-semibold text-[#254F3B]">
                Redención afectada
              </h3>

              <DetailRow label="Redención" value={`#${review.redemption.id}`} />

              <DetailRow
                label="Venta de la redención"
                value={`#${review.redemption.saleId}`}
              />

              {review.redemption.saleId !== review.sale.id && (
                <p className="rounded-lg bg-[#FAF6EC] p-3 text-xs leading-relaxed text-[#806330]">
                  La venta donde se utilizó la recompensa es diferente de la
                  venta que originó este caso.
                </p>
              )}

              <DetailRow
                label="Estado registrado"
                value={statusLabel(review.redemption.status)}
              />

              <DetailRow
                label="Subtotal elegible"
                value={money(review.redemption.eligibleSubtotal)}
              />

              <DetailRow
                label="Descuento aplicado"
                value={money(review.redemption.discountAmount)}
              />

              <DetailRow
                label="Importe elegible final"
                value={money(review.redemption.finalEligibleAmount)}
              />

              <DetailRow
                label="Base de comisión protegida"
                value={money(review.redemption.protectedCommissionBaseAmount)}
              />

              <DetailRow
                label="Fecha de redención"
                value={formatDate(review.redemption.redeemedAt)}
              />

              {review.redemption.reversedAt && (
                <DetailRow
                  label="Fecha de reversión"
                  value={formatDate(review.redemption.reversedAt)}
                />
              )}
            </div>
          )}
        </DetailSection>

        {/* Original reason */}

        <DetailSection title="Motivo del caso" Icon={ShieldAlert}>
          <p className="break-words whitespace-pre-wrap text-sm leading-relaxed text-neutral-700">
            {review.reason}
          </p>

          <DetailRow
            label="Registrado por"
            value={
              review.createdBy
                ? (review.createdBy.name ?? `Usuario #${review.createdBy.id}`)
                : "Sistema"
            }
          />
        </DetailSection>

        {/* Protected administrative closure */}

        {isPending ? (
          <section className="rounded-2xl border border-[#E8D3A0] bg-[#FAF6EC] p-5 text-[#806330]">
            <div className="flex items-center gap-3">
              <LockKeyhole size={23} />

              <h2 className="text-lg font-semibold">Verificación requerida</h2>
            </div>

            <p className="mt-4 text-sm leading-relaxed">
              {review.closurePolicy.message}
            </p>

            <div className="mt-5 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#EDE7DA] px-4 text-sm font-semibold">
              <LockKeyhole size={18} />
              Cierre bloqueado
            </div>

            <p className="mt-4 text-xs leading-relaxed">
              El caso permanecerá pendiente hasta completar la verificación
              requerida. No se liberarán restricciones ni se modificarán
              beneficios automáticamente.
            </p>
          </section>
        ) : (
          <DetailSection title="Resolución administrativa" Icon={CheckCircle}>
            <DetailRow
              label="Estado final"
              value={reviewStatusLabels[review.status]}
            />

            <DetailRow
              label="Cerrado por"
              value={
                review.resolvedBy
                  ? (review.resolvedBy.name ??
                    `Usuario #${review.resolvedBy.id}`)
                  : "No registrado"
              }
            />

            <DetailRow
              label="Fecha de cierre"
              value={
                review.resolvedAt
                  ? formatDate(review.resolvedAt)
                  : "No registrada"
              }
            />

            <div className="rounded-xl bg-neutral-50 p-4">
              <p className="text-xs font-semibold text-neutral-600">
                Nota de resolución
              </p>

              <p className="mt-2 break-words whitespace-pre-wrap text-sm text-neutral-700">
                {review.resolutionNote ?? "No registrada"}
              </p>
            </div>
          </DetailSection>
        )}

        {/* Case-specific audit history */}

        <DetailSection title="Historial del caso" Icon={Clock}>
          {review.activity.length === 0 ? (
            <p className="text-sm text-neutral-500">
              No se encontraron registros de auditoría para este caso.
            </p>
          ) : (
            <div className="divide-y divide-neutral-100">
              {review.activity.map((event) => (
                <article
                  key={event.id}
                  className="flex items-start gap-3 py-4 first:pt-0 last:pb-0"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8EDE3]">
                    <Clock size={17} className="text-[#254F3B]" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium">
                      {event.description}
                    </p>

                    <p className="mt-1 text-xs text-neutral-500">
                      {formatDate(event.createdAt)}
                    </p>

                    <p className="mt-1 text-xs text-neutral-500">
                      {event.actorUserId === null
                        ? "Sistema"
                        : `Usuario #${event.actorUserId}`}
                    </p>

                    {event.reason && (
                      <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600">
                        {event.reason}
                      </p>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}

          {review.hasMoreActivity && (
            <p className="text-xs text-neutral-500">
              Se muestran los 20 eventos más recientes.
            </p>
          )}
        </DetailSection>

        <footer className="pb-4 text-center text-xs text-neutral-500">
          Consulta administrativa de solo lectura.
        </footer>
      </div>
    </main>
  );
}
