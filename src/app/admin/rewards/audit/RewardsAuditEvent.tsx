import Link from "next/link";

import {
  Activity,
  ArrowRight,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Gift,
  Pause,
  Play,
  Settings,
  ShieldAlert,
  UserRound,
  Flower,
} from "lucide-react";

import type { OwnerAuditEvent } from "@/lib/loyalty/owner-audit-directory";

import {
  rewardsSettingsLabels,
  type EditableRewardsField,
} from "@/lib/loyalty/owner-program-settings";

type AuditValue = string | number | boolean | null;

const fieldLabels: Record<string, string> = {
  ...rewardsSettingsLabels,

  status: "Estado",
  type: "Tipo",
  version: "Versión",
  programVersion: "Versión del programa",
  birthdayCampaignPaused: "Campaña de cumpleaños pausada",
  referralCampaignPaused: "Campaña de referidos pausada",

  launchedAt: "Fecha de lanzamiento",
  pausedAt: "Fecha de pausa",
  enrolledAt: "Fecha de inscripción",
  earnedAt: "Fecha de acumulación",
  issuedAt: "Fecha de emisión",
  expiresAt: "Fecha de vencimiento",
  redeemedAt: "Fecha de redención",
  reversedAt: "Fecha de reversión",
  resolvedAt: "Fecha de resolución",

  discountPercent: "Porcentaje de descuento",
  maximumDiscount: "Descuento máximo",
  minimumPurchase: "Compra mínima",

  eligibleSubtotal: "Subtotal elegible",
  discountAmount: "Descuento aplicado",
  finalEligibleAmount: "Importe elegible final",
  protectedCommissionBaseAmount: "Base de comisión protegida",

  qualifyingAmount: "Importe elegible",
  correctedEligibleAmount: "Importe elegible corregido",

  stampsRequired: "Sellos requeridos",
  requiredStamps: "Sellos requeridos",
  validityDays: "Vigencia",

  customerId: "Cliente",
  memberId: "Membresía",
  saleId: "Venta",
  rewardId: "Recompensa",
  stampId: "Sello",
  redemptionId: "Redención",

  operation: "Operación",
  initialActivation: "Activación inicial",
  changedFieldCount: "Campos modificados",
  existingRewardsModified: "Recompensas existentes modificadas",
  expirationDatesExtended: "Vencimientos extendidos",

  fullyRefunded: "Reembolso total",
  termsVersion: "Versión de términos",
  privacyPolicyVersion: "Versión de privacidad",
  financialAdjustmentPerformed: "Ajuste financiero realizado",
  rewardAdjustmentPerformed: "Ajuste de recompensa realizado",
};

const valueLabels: Record<string, string> = {
  ACTIVE: "Activo",
  PAUSED: "Pausado",
  DRAFT: "Borrador",
  AVAILABLE: "Disponible",
  CONSUMED: "Utilizado",
  REDEEMED: "Redimida",
  EXPIRED: "Vencido",
  REVERSED: "Revertido",
  REVOKED: "Revocada",
  COMPLETED: "Completado",
  PENDING: "Pendiente",
  RESOLVED: "Resuelto",
  DISMISSED: "Descartado",
  SUSPENDED: "Suspendido",
  REQUIRES_REVIEW: "Requiere revisión",

  WELCOME: "Bienvenida",
  VISIT_MILESTONE: "Fidelidad",
  BIRTHDAY: "Cumpleaños",
  REFERRAL: "Invitación",

  PAUSE: "Pausa",
  RESUME: "Reanudación",
  QUALIFIED: "Elegible",
};

const moneyFields = new Set([
  "minimumQualifyingPurchase",
  "welcomeMaximumDiscount",
  "welcomeMinimumPurchase",
  "rewardMaximumDiscount",
  "rewardMinimumPurchase",
  "maximumDiscount",
  "minimumPurchase",
  "eligibleSubtotal",
  "discountAmount",
  "finalEligibleAmount",
  "protectedCommissionBaseAmount",
  "qualifyingAmount",
  "correctedEligibleAmount",
]);

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(value);
}

function formatValue(field: string, value: AuditValue) {
  if (value === null) {
    return "Sin valor registrado";
  }

  if (typeof value === "boolean") {
    return value ? "Sí" : "No";
  }

  if (typeof value === "number") {
    if (moneyFields.has(field)) {
      return `$${value.toLocaleString("es-CO")} COP`;
    }

    if (field.endsWith("Percent") || field === "discountPercent") {
      return `${value}%`;
    }

    if (field.endsWith("Days") || field === "validityDays") {
      return `${value} días`;
    }

    return String(value);
  }

  if (field.endsWith("At") && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const date = new Date(value);

    if (Number.isFinite(date.getTime())) {
      return formatDate(date);
    }
  }

  return Object.prototype.hasOwnProperty.call(valueLabels, value)
    ? valueLabels[value]
    : value;
}

function getEventIcon(event: OwnerAuditEvent) {
  if (event.action === "PROGRAM_PAUSED") {
    return Pause;
  }

  if (event.action === "PROGRAM_ACTIVATED") {
    return Play;
  }

  if (event.action.startsWith("PROGRAM_")) {
    return Settings;
  }

  if (
    event.action.startsWith("MEMBER_") ||
    event.action === "PHONE_VERIFIED" ||
    event.action === "CONSENT_UPDATED"
  ) {
    return UserRound;
  }

  if (event.action.startsWith("STAMP_")) {
    return Flower;
  }

  if (
    event.action.startsWith("REWARD_") ||
    event.action.startsWith("REDEMPTION_")
  ) {
    return Gift;
  }

  if (event.action === "REVIEW_REQUIRED") {
    return ShieldAlert;
  }

  if (event.action === "MANUAL_ADJUSTMENT") {
    return ClipboardList;
  }

  return Activity;
}

export default function RewardsAuditEvent({
  event,
}: {
  event: OwnerAuditEvent;
}) {
  const Icon = getEventIcon(event);

  const attention =
    event.action === "PROGRAM_PAUSED" || event.action === "REVIEW_REQUIRED";

  const primaryChanges = event.changes.filter(
    (change) =>
      change.field === "status" ||
      Object.prototype.hasOwnProperty.call(
        rewardsSettingsLabels,
        change.field as EditableRewardsField,
      ),
  );

  const metadataEntries = Object.entries(event.metadata);

  return (
    <article className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
            attention
              ? "bg-[#F3EBDD] text-[#806330]"
              : "bg-[#E8EDE3] text-[#254F3B]"
          }`}
        >
          <Icon size={23} />
        </div>

        <div className="min-w-0 flex-1">
          <h2 className="break-words font-semibold text-neutral-900">
            {event.title}
          </h2>

          <p className="mt-1 text-xs text-neutral-500">
            {event.actor
              ? event.actor.name || `Usuario #${event.actor.id}`
              : "Sistema o cliente"}
            {" · "}
            Versión {event.programVersion}
          </p>

          <p className="mt-2 flex items-center gap-2 text-xs text-neutral-500">
            <CalendarDays size={14} className="shrink-0" />

            {formatDate(event.createdAt)}
          </p>
        </div>

        <span className="shrink-0 text-xs text-neutral-400">#{event.id}</span>
      </div>

      <p className="mt-4 break-words text-sm leading-relaxed text-neutral-600">
        {event.description}
      </p>

      {event.member && (
        <Link
          href={`/staff/customers/${event.member.customer.id}`}
          prefetch={false}
          className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-neutral-50 p-3 text-sm font-medium text-[#254F3B]"
        >
          <span className="min-w-0 break-words">
            {event.member.customer.name}
          </span>

          <ChevronRight size={18} className="shrink-0" />
        </Link>
      )}

      {primaryChanges.length > 0 && (
        <div className="mt-4 space-y-3">
          {primaryChanges.slice(0, 3).map((change) => (
            <div
              key={change.field}
              className="rounded-xl border border-neutral-200 p-3"
            >
              <p className="text-xs font-semibold text-neutral-700">
                {fieldLabels[change.field] ?? change.field}
              </p>

              <div className="mt-3 flex items-center gap-2">
                <div className="min-w-0 flex-1 rounded-lg bg-neutral-100 p-3">
                  <p className="text-xs text-neutral-500">Estado anterior</p>

                  <p className="mt-2 break-words text-sm font-semibold text-neutral-700">
                    {formatValue(change.field, change.previous)}
                  </p>
                </div>

                <ArrowRight size={17} className="shrink-0 text-neutral-400" />

                <div className="min-w-0 flex-1 rounded-lg bg-[#E8EDE3] p-3">
                  <p className="text-xs text-[#254F3B]">Nuevo estado</p>

                  <p className="mt-2 break-words text-sm font-semibold text-[#254F3B]">
                    {formatValue(change.field, change.next)}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {event.reason && (
        <div className="mt-4 rounded-xl bg-neutral-50 p-3">
          <p className="text-xs font-semibold text-neutral-600">Motivo</p>

          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-neutral-700">
            {event.reason}
          </p>
        </div>
      )}

      <details className="mt-4 border-t border-neutral-200 pt-4">
        <summary className="cursor-pointer text-sm font-medium text-[#254F3B]">
          Consultar detalles
        </summary>

        <div className="mt-4 space-y-5">
          <div className="space-y-2 text-xs text-neutral-600">
            <p>Evento #{event.id}</p>

            <p>
              Registro: {event.entityType}
              {event.entityId !== null ? ` #${event.entityId}` : ""}
            </p>

            {event.actor && <p>Usuario #{event.actor.id}</p>}

            {event.member && <p>Membresía #{event.member.id}</p>}
          </div>

          {event.changes.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-[#254F3B]">
                Cambios registrados
              </h3>

              <div className="mt-3 divide-y divide-neutral-100">
                {event.changes.map((change) => (
                  <div key={change.field} className="py-3">
                    <p className="text-xs font-semibold text-neutral-700">
                      {fieldLabels[change.field] ?? change.field}
                    </p>

                    <div className="mt-2 grid grid-cols-2 gap-3 text-xs">
                      <div className="min-w-0 break-words text-neutral-500">
                        {formatValue(change.field, change.previous)}
                      </div>

                      <div className="min-w-0 break-words font-medium text-[#254F3B]">
                        {formatValue(change.field, change.next)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {metadataEntries.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-[#254F3B]">
                Información adicional
              </h3>

              <div className="mt-3 space-y-3">
                {metadataEntries.map(([field, value]) => (
                  <div
                    key={field}
                    className="flex items-start justify-between gap-4 text-xs"
                  >
                    <span className="min-w-0 break-words text-neutral-500">
                      {fieldLabels[field] ?? field}
                    </span>

                    <span className="max-w-[55%] break-words text-right font-medium text-neutral-800">
                      {formatValue(field, value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {event.entityType === "LoyaltyReviewCase" &&
            event.entityId !== null && (
              <Link
                href={`/admin/rewards/reviews/${event.entityId}`}
                prefetch={false}
                className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 p-3 text-sm font-medium text-[#254F3B]"
              >
                Consultar caso de revisión
                <ChevronRight size={18} />
              </Link>
            )}
        </div>
      </details>
    </article>
  );
}
