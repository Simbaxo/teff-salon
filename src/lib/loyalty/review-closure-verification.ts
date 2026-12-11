import type { LoyaltyReviewCaseType } from "@/generated/prisma/client";

export type LoyaltyReviewClosureRequirement =
  | "INVALIDATED_REWARD_RECONCILIATION"
  | "PARTIAL_REFUND_RECONCILIATION"
  | "FINANCIAL_REFUND_VERIFICATION"
  | "REWARD_LIFECYCLE_RECONCILIATION"
  | "MEMBERSHIP_ACTIVITY_RECONCILIATION"
  | "CUSTOMER_ATTRIBUTION_VERIFICATION"
  | "MANUAL_STAMP_VERIFICATION";

export type LoyaltyReviewClosurePolicy = {
  requirement: LoyaltyReviewClosureRequirement;
  message: string;
  automaticClosureAllowed: false;
};

const CLOSURE_POLICIES = {
  REDEEMED_REWARD_INVALIDATED: {
    requirement: "INVALIDATED_REWARD_RECONCILIATION",

    message:
      "Se debe reconciliar la recompensa afectada antes de cerrar el caso.",

    automaticClosureAllowed: false,
  },

  REDEEMED_REFERRAL_INVALIDATED: {
    requirement: "INVALIDATED_REWARD_RECONCILIATION",
    message: "Se debe reconciliar la recompensa por invitación afectada antes de cerrar el caso.",
    automaticClosureAllowed: false,
  },

  PARTIAL_REFUND: {
    requirement: "PARTIAL_REFUND_RECONCILIATION",

    message:
      "Se debe verificar el reembolso parcial y corregir los beneficios afectados.",

    automaticClosureAllowed: false,
  },

  WELCOME_REFUND_VERIFICATION: {
    requirement: "FINANCIAL_REFUND_VERIFICATION",

    message:
      "Se debe verificar el reembolso financiero y la elegibilidad de la recompensa de bienvenida.",

    automaticClosureAllowed: false,
  },

  REWARD_RESTORATION_BLOCKED: {
    requirement: "REWARD_LIFECYCLE_RECONCILIATION",

    message:
      "Se debe reconciliar el estado de la recompensa antes de cerrar el caso.",

    automaticClosureAllowed: false,
  },

  INCONSISTENT_ACTIVITY: {
    requirement: "MEMBERSHIP_ACTIVITY_RECONCILIATION",

    message: "Se debe reconciliar la actividad y el saldo de la membresía.",

    automaticClosureAllowed: false,
  },

  AMBIGUOUS_CUSTOMER_ATTRIBUTION: {
    requirement: "CUSTOMER_ATTRIBUTION_VERIFICATION",

    message:
      "Se debe verificar a qué cliente corresponde la actividad de fidelización.",

    automaticClosureAllowed: false,
  },

  MANUAL_STAMP_REVIEW: {
    requirement: "MANUAL_STAMP_VERIFICATION",

    message: "Se debe verificar o corregir el sello manual afectado.",

    automaticClosureAllowed: false,
  },
} as const satisfies Record<LoyaltyReviewCaseType, LoyaltyReviewClosurePolicy>;

// Determine the evidence required before
// releasing an administrative restriction.
//
// A written explanation or an OWNER role
// does not independently establish that
// the underlying issue has been corrected.

export function getLoyaltyReviewClosurePolicy(
  type: LoyaltyReviewCaseType,
): LoyaltyReviewClosurePolicy {
  if (!Object.prototype.hasOwnProperty.call(CLOSURE_POLICIES, type)) {
    throw new Error("LOYALTY_UNKNOWN_REVIEW_CLOSURE_TYPE");
  }

  return {
    ...CLOSURE_POLICIES[type],
  };
}

// Fail closed until a trusted server-side
// verification workflow establishes that
// the underlying issue has been addressed.
//
// Never accept a browser-provided boolean
// as proof of financial reconciliation.
//
// Both resolution and dismissal require
// evidence before releasing restrictions.

export function assertLoyaltyReviewClosureVerified(
  type: LoyaltyReviewCaseType,
): void {
  const policy = getLoyaltyReviewClosurePolicy(type);

  throw new Error(
    `LOYALTY_REVIEW_CLOSURE_VERIFICATION_REQUIRED:${policy.requirement}`,
  );
}
