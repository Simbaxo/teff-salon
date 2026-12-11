import type {
  LoyaltyReviewCaseType,
  LoyaltyReviewCaseStatus,
} from "@/generated/prisma/client";

export const reviewTypeLabels: Record<LoyaltyReviewCaseType, string> = {
  REDEEMED_REFERRAL_INVALIDATED: "Recompensa por invitación utilizada afectada",
  REDEEMED_REWARD_INVALIDATED: "Recompensa utilizada afectada",

  PARTIAL_REFUND: "Reembolso parcial",

  WELCOME_REFUND_VERIFICATION: "Verificación de reembolso de bienvenida",

  REWARD_RESTORATION_BLOCKED: "Restauración de recompensa bloqueada",

  INCONSISTENT_ACTIVITY: "Actividad inconsistente",

  AMBIGUOUS_CUSTOMER_ATTRIBUTION: "Identificación de cliente ambigua",

  MANUAL_STAMP_REVIEW: "Revisión manual de sello",
};

export const reviewStatusLabels: Record<LoyaltyReviewCaseStatus, string> = {
  PENDING: "Pendiente",
  RESOLVED: "Resuelto",
  DISMISSED: "Descartado",
};

export const reviewStatusStyles: Record<LoyaltyReviewCaseStatus, string> = {
  PENDING: "bg-[#F3EBDD] text-[#806330]",

  RESOLVED: "bg-[#E8EDE3] text-[#254F3B]",

  DISMISSED: "bg-neutral-100 text-neutral-600",
};
