import type { EditableRewardsSettings } from "./owner-program-settings";

import { getChangedRewardsFields } from "./owner-program-settings";

// Current draft terms for the initial local release.
//
// Production publication requires explicit approval.
// Do not silently replace an existing published version.

export const REWARDS_TERMS_DRAFT = Object.freeze({
  version: "local-test-v1",

  settings: Object.freeze({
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
  } satisfies EditableRewardsSettings),
});

export function validateRewardsTermsConsistency(
  settings: EditableRewardsSettings,
  termsVersion: string | undefined,
) {
  if (
    !termsVersion ||
    termsVersion !== REWARDS_TERMS_DRAFT.version ||
    process.env.NODE_ENV === "production"
  ) {
    return {
      valid: false as const,

      code: "TERMS_VERSION_NOT_APPROVED",

      message:
        "La versión de los términos y condiciones requiere aprobación antes de publicar cambios.",
    };
  }

  const differences = getChangedRewardsFields(
    REWARDS_TERMS_DRAFT.settings,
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
    termsVersion,
  };
}
