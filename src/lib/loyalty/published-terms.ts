import type { EditableRewardsSettings } from "./owner-program-settings";

import { getChangedRewardsFields } from "./owner-program-settings";
import type { LoyaltyProgramConfig } from "./types";

import {
  REWARDS_LEGAL_DOCUMENTS,
  REWARDS_CAMPAIGN_LEGAL_DOCUMENTS,
  LOCAL_REWARDS_LEGAL_VERSIONS,
  resolveApprovedLoyaltyLegalVersions,
} from "./legal-documents";

// Financial conditions associated with the
// proposed initial production terms.
//
// Keep these values explicit and independent
// of mutable program defaults.

export const REWARDS_INITIAL_TERMS_SETTINGS = Object.freeze({
  minimumQualifyingPurchase: 60000,

  welcomeDiscountEnabled: true,
  welcomeDiscountPercent: 10,
  welcomeMaximumDiscount: 20000,
  welcomeMinimumPurchase: 60000,
  welcomeValidityDays: 30,

  rewardDiscountPercent: 20,
  rewardMaximumDiscount: 40000,
  rewardMinimumPurchase: 60000,
  rewardValidityDays: 60,
} satisfies EditableRewardsSettings);

export const REWARDS_PROTECTED_TERMS_SETTINGS = Object.freeze({
  stampsRequired: 5,
  maximumStampsPerDay: 1,
  stampInactivityDays: 365,

  maximumRedemptionsPerDay: 1,

  protectTechnicianCommissions: true,
  allowDiscountStacking: false,
  earnStampsOnRedemption: true,
  allowRewardAccumulation: true,

} satisfies Partial<LoyaltyProgramConfig>);

export type ProtectedRewardsTermsField =
  keyof typeof REWARDS_PROTECTED_TERMS_SETTINGS;

// Preserve compatibility with the existing
// OWNER settings interface and local tests.

export const REWARDS_TERMS_DRAFT = Object.freeze({
  version: LOCAL_REWARDS_LEGAL_VERSIONS.termsVersion,

  settings: REWARDS_INITIAL_TERMS_SETTINGS,
});

// Production document conditions.
//
// Publication approval is controlled separately
// by the central legal document registry.

export const REWARDS_PRODUCTION_TERMS = Object.freeze({
  version: REWARDS_LEGAL_DOCUMENTS.terms.version,

  settings: REWARDS_INITIAL_TERMS_SETTINGS,
});

export function validateRewardsTermsConsistency(
  settings: EditableRewardsSettings,
  termsVersion: string | undefined,
  privacyPolicyVersion: string | undefined = process.env
    .TEFF_LOYALTY_PRIVACY_VERSION,
  now: Date = new Date(),
) {
  const approvedVersions = resolveApprovedLoyaltyLegalVersions({
    termsVersion,
    privacyPolicyVersion,
    now,
  });

  if (!approvedVersions) {
    return {
      valid: false as const,

      code: "TERMS_VERSION_NOT_APPROVED",

      message:
        "La versión de los términos y condiciones requiere aprobación antes de publicar cambios.",
    };
  }

  const registeredTerms =
    approvedVersions.termsVersion === REWARDS_TERMS_DRAFT.version
      ? REWARDS_TERMS_DRAFT
      : approvedVersions.termsVersion === REWARDS_PRODUCTION_TERMS.version
        ? REWARDS_PRODUCTION_TERMS
        : approvedVersions.termsVersion === REWARDS_CAMPAIGN_LEGAL_DOCUMENTS.terms.version
          ? { settings: REWARDS_INITIAL_TERMS_SETTINGS }
          : null;

  if (!registeredTerms) {
    return {
      valid: false as const,

      code: "TERMS_VERSION_NOT_APPROVED",

      message:
        "No existe una configuración registrada para esta versión de los términos y condiciones.",
    };
  }

  const differences = getChangedRewardsFields(
    registeredTerms.settings,
    settings,
  );

  if (differences.length > 0) {
    return {
      valid: false as const,

      code: "TERMS_UPDATE_REQUIRED",

      message:
        "Los cambios propuestos no coinciden con los términos y condiciones registrados. Se requiere publicar una nueva versión.",

      fields: differences,
    };
  }

  return {
    valid: true as const,

    termsVersion: approvedVersions.termsVersion,
  };
}

// Validate the complete program configuration against
// the registered customer-facing and financial rules.
//
// Intended for enrollment, configuration changes
// and initial program activation.

export function validateCompleteRewardsTermsConsistency(
  program: LoyaltyProgramConfig,
  termsVersion: string | undefined,
  privacyPolicyVersion: string | undefined,
  now: Date = new Date(),
) {
  const financialValidation = validateRewardsTermsConsistency(
    program,
    termsVersion,
    privacyPolicyVersion,
    now,
  );

  if (!financialValidation.valid) {
    return financialValidation;
  }

  const protectedFields = Object.keys(
    REWARDS_PROTECTED_TERMS_SETTINGS,
  ) as ProtectedRewardsTermsField[];

  const differences = protectedFields.filter(
    (field) => program[field] !== REWARDS_PROTECTED_TERMS_SETTINGS[field],
  );

  if (differences.length > 0) {
    return {
      valid: false as const,

      code: "PROTECTED_TERMS_UPDATE_REQUIRED",

      message:
        "Las reglas protegidas del programa no coinciden con las condiciones registradas.",

      fields: differences,
    };
  }

  return {
    valid: true as const,

    termsVersion: financialValidation.termsVersion,
  };
}
