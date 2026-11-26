import type { LoyaltyProgramConfig } from "./types";

export const editableRewardsFields = [
  "minimumQualifyingPurchase",

  "welcomeDiscountEnabled",
  "welcomeDiscountPercent",
  "welcomeMaximumDiscount",
  "welcomeMinimumPurchase",
  "welcomeValidityDays",

  "rewardDiscountPercent",
  "rewardMaximumDiscount",
  "rewardMinimumPurchase",
  "rewardValidityDays",
] as const;

export type EditableRewardsField = (typeof editableRewardsFields)[number];

export type EditableRewardsSettings = Pick<
  LoyaltyProgramConfig,
  EditableRewardsField
>;

export const rewardsSettingsLabels: Record<EditableRewardsField, string> = {
  minimumQualifyingPurchase: "Compra mínima para acumular sellos",

  welcomeDiscountEnabled: "Promoción de bienvenida",

  welcomeDiscountPercent: "Descuento de bienvenida",

  welcomeMaximumDiscount: "Tope de bienvenida",

  welcomeMinimumPurchase: "Compra mínima de bienvenida",

  welcomeValidityDays: "Vigencia de bienvenida",

  rewardDiscountPercent: "Descuento de fidelidad",

  rewardMaximumDiscount: "Tope de fidelidad",

  rewardMinimumPurchase: "Compra mínima de fidelidad",

  rewardValidityDays: "Vigencia de fidelidad",
};

export function pickEditableRewardsSettings(
  program: EditableRewardsSettings,
): EditableRewardsSettings {
  return {
    minimumQualifyingPurchase: program.minimumQualifyingPurchase,

    welcomeDiscountEnabled: program.welcomeDiscountEnabled,

    welcomeDiscountPercent: program.welcomeDiscountPercent,

    welcomeMaximumDiscount: program.welcomeMaximumDiscount,

    welcomeMinimumPurchase: program.welcomeMinimumPurchase,

    welcomeValidityDays: program.welcomeValidityDays,

    rewardDiscountPercent: program.rewardDiscountPercent,

    rewardMaximumDiscount: program.rewardMaximumDiscount,

    rewardMinimumPurchase: program.rewardMinimumPurchase,

    rewardValidityDays: program.rewardValidityDays,
  };
}

export function getChangedRewardsFields(
  previous: EditableRewardsSettings,
  next: EditableRewardsSettings,
): EditableRewardsField[] {
  return editableRewardsFields.filter(
    (field) => previous[field] !== next[field],
  );
}

export function parseEditableRewardsSettings(
  input: unknown,
): EditableRewardsSettings | null {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return null;
  }

  const record = input as Record<string, unknown>;

  const keys = Object.keys(record);

  if (
    keys.length !== editableRewardsFields.length ||
    keys.some(
      (key) => !editableRewardsFields.includes(key as EditableRewardsField),
    )
  ) {
    return null;
  }

  for (const field of editableRewardsFields) {
    if (!Object.prototype.hasOwnProperty.call(record, field)) {
      return null;
    }

    const value = record[field];

    if (field === "welcomeDiscountEnabled") {
      if (typeof value !== "boolean") {
        return null;
      }

      continue;
    }

    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < 1 ||
      value > 2_147_483_647
    ) {
      return null;
    }

    // A fully free checkout is not currently supported.

    if (field.endsWith("DiscountPercent") && value > 99) {
      return null;
    }

    // Bound editable reward validity periods.

    if (field.endsWith("ValidityDays") && value > 3650) {
      return null;
    }
  }

  return pickEditableRewardsSettings(record as EditableRewardsSettings);
}
