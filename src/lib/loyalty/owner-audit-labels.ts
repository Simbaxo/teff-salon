import type { LoyaltyAuditAction } from "@/generated/prisma/client";

export type AuditCategory =
  | "all"
  | "program"
  | "members"
  | "stamps"
  | "rewards"
  | "reviews"
  | "visits"
  | "history";

export const auditActionLabels: Record<LoyaltyAuditAction, string> = {
  PROGRAM_CREATED: "Programa creado",
  PROGRAM_UPDATED: "Configuración actualizada",
  PROGRAM_ACTIVATED: "Programa activado",
  PROGRAM_PAUSED: "Programa pausado",

  MEMBER_ENROLLED: "Nueva membresía",
  MEMBER_SUSPENDED: "Membresía suspendida",
  MEMBER_REACTIVATED: "Membresía reactivada",

  CONSENT_UPDATED: "Consentimiento actualizado",
  PHONE_VERIFIED: "Celular verificado",

  STAMP_EARNED: "Sello acumulado",
  STAMP_CONSUMED: "Sello utilizado",
  STAMP_EXPIRED: "Sello vencido",
  STAMP_REVERSED: "Sello revertido",
  STAMP_RECOVERED: "Sello recuperado",

  REWARD_ISSUED: "Recompensa emitida",
  REWARD_REDEEMED: "Recompensa utilizada",
  REWARD_EXPIRED: "Recompensa vencida",
  REWARD_REVOKED: "Recompensa revocada",
  REWARD_RESTORED: "Recompensa restaurada",

  REDEMPTION_REVERSED: "Redención revertida",

  HISTORICAL_IMPORT: "Importación histórica",

  MANUAL_ADJUSTMENT: "Ajuste administrativo",
  REVIEW_REQUIRED: "Revisión requerida",

  VISIT_QUALIFIED: "Compra elegible registrada",
  VISIT_REVERSED: "Compra elegible revertida",
};

export const auditCategoryLabels: Record<AuditCategory, string> = {
  all: "Todos",
  program: "Programa",
  members: "Membresías",
  stamps: "Sellos",
  rewards: "Recompensas",
  reviews: "Revisiones",
  visits: "Compras elegibles",
  history: "Importaciones",
};

export const auditCategoryActions: Record<
  Exclude<AuditCategory, "all">,
  LoyaltyAuditAction[]
> = {
  program: [
    "PROGRAM_CREATED",
    "PROGRAM_UPDATED",
    "PROGRAM_ACTIVATED",
    "PROGRAM_PAUSED",
  ],

  members: [
    "MEMBER_ENROLLED",
    "MEMBER_SUSPENDED",
    "MEMBER_REACTIVATED",
    "CONSENT_UPDATED",
    "PHONE_VERIFIED",
  ],

  stamps: [
    "STAMP_EARNED",
    "STAMP_CONSUMED",
    "STAMP_EXPIRED",
    "STAMP_REVERSED",
    "STAMP_RECOVERED",
  ],

  rewards: [
    "REWARD_ISSUED",
    "REWARD_REDEEMED",
    "REWARD_EXPIRED",
    "REWARD_REVOKED",
    "REWARD_RESTORED",
    "REDEMPTION_REVERSED",
  ],

  reviews: ["REVIEW_REQUIRED", "MANUAL_ADJUSTMENT"],

  visits: ["VISIT_QUALIFIED", "VISIT_REVERSED"],

  history: ["HISTORICAL_IMPORT"],
};

export function resolveAuditCategory(value: unknown): AuditCategory {
  if (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(auditCategoryLabels, value)
  ) {
    return value as AuditCategory;
  }

  return "all";
}
