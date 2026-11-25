import { LOYALTY_PROGRAM_ID } from "./constants";

import type { LoyaltyProgramConfig } from "./types";

export type LoyaltyConfigInput = Pick<
  LoyaltyProgramConfig,
  | "id"
  | "name"
  | "status"
  | "minimumQualifyingPurchase"
  | "stampsRequired"
  | "maximumStampsPerDay"
  | "stampInactivityDays"
  | "rewardDiscountPercent"
  | "rewardMaximumDiscount"
  | "rewardMinimumPurchase"
  | "rewardValidityDays"
  | "maximumRedemptionsPerDay"
  | "welcomeDiscountEnabled"
  | "welcomeDiscountPercent"
  | "welcomeMaximumDiscount"
  | "welcomeMinimumPurchase"
  | "welcomeValidityDays"
  | "protectTechnicianCommissions"
  | "allowDiscountStacking"
  | "earnStampsOnRedemption"
  | "allowRewardAccumulation"
  | "historicalLookbackDays"
  | "digitalNotificationsEnabled"
  | "whatsappNotificationsEnabled"
  | "version"
>;

export type LoyaltyConfigValidationError = {
  field: keyof LoyaltyConfigInput;
  message: string;
};

const MAX_DATABASE_INTEGER = 2_147_483_647;

export function validateLoyaltyConfig(config: LoyaltyConfigInput): {
  valid: boolean;
  errors: LoyaltyConfigValidationError[];
} {
  const errors: LoyaltyConfigValidationError[] = [];

  function addError(field: keyof LoyaltyConfigInput, message: string) {
    errors.push({ field, message });
  }

  function validateInteger(
    field: keyof LoyaltyConfigInput,
    minimum: number,
    maximum = MAX_DATABASE_INTEGER,
  ) {
    const value = config[field];

    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < minimum ||
      value > maximum
    ) {
      addError(
        field,
        `El valor debe ser un número entero entre ${minimum} y ${maximum}.`,
      );
    }
  }

  // Validate singleton configuration identity.
  if (config.id !== LOYALTY_PROGRAM_ID) {
    addError("id", "El identificador del programa no es válido.");
  }

  // Validate program name.
  if (
    typeof config.name !== "string" ||
    config.name.trim().length === 0 ||
    config.name.length > 100
  ) {
    addError(
      "name",
      "El nombre del programa debe contener entre 1 y 100 caracteres.",
    );
  }

  // Validate program lifecycle status.
  if (!["DRAFT", "ACTIVE", "PAUSED"].includes(config.status)) {
    addError("status", "El estado del programa no es válido.");
  }

  // Validate stamp configuration.
  validateInteger("minimumQualifyingPurchase", 1);
  validateInteger("stampsRequired", 1);
  validateInteger("stampInactivityDays", 1);

  // Current database constraints require one stamp per day.
  validateInteger("maximumStampsPerDay", 1, 1);

  // Validate earned reward configuration.
  validateInteger("rewardDiscountPercent", 1, 100);
  validateInteger("rewardMaximumDiscount", 1);
  validateInteger("rewardMinimumPurchase", 1);
  validateInteger("rewardValidityDays", 1);

  // Current database constraints require one redemption per day.
  validateInteger("maximumRedemptionsPerDay", 1, 1);

  // Validate welcome reward configuration.
  validateInteger("welcomeDiscountPercent", 1, 100);
  validateInteger("welcomeMaximumDiscount", 1);
  validateInteger("welcomeMinimumPurchase", 1);
  validateInteger("welcomeValidityDays", 1);

  // Validate historical import configuration.
  validateInteger("historicalLookbackDays", 0);

  // Validate configuration revision.
  validateInteger("version", 1);

  const booleanFields = [
    "welcomeDiscountEnabled",
    "protectTechnicianCommissions",
    "allowDiscountStacking",
    "earnStampsOnRedemption",
    "allowRewardAccumulation",
    "digitalNotificationsEnabled",
    "whatsappNotificationsEnabled",
  ] as const;

  for (const field of booleanFields) {
    if (typeof config[field] !== "boolean") {
      addError(field, "El valor debe ser verdadero o falso.");
    }
  }

  // Preserve approved financial policies for Phase 1.
  if (config.protectTechnicianCommissions !== true) {
    addError(
      "protectTechnicianCommissions",
      "Las comisiones de las técnicas deben estar protegidas.",
    );
  }

  if (config.allowDiscountStacking !== false) {
    addError("allowDiscountStacking", "No se permite combinar descuentos.");
  }

  if (config.earnStampsOnRedemption !== true) {
    addError(
      "earnStampsOnRedemption",
      "Las redenciones elegibles deben permitir acumular sellos.",
    );
  }

  if (config.allowRewardAccumulation !== true) {
    addError(
      "allowRewardAccumulation",
      "La acumulación de recompensas debe estar habilitada.",
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
