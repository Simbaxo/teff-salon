import { BIRTHDAY_REWARD_TERMS } from "./birthday-reward-dates";
import type { WaiaTemplateComponent } from "@/lib/whatsapp/waia-client";

type RewardTerms = {
  discountPercent: number;
  maximumDiscount: number;
  minimumPurchase: number;
  expiresAt: Date;
};

export type LoyaltyWaiaTemplateInput =
  | {
      type: "WELCOME";
    }
  | {
      type: "REWARD_UNLOCKED";
      reward: RewardTerms & {
        requiredStamps: number;
      };
    }
  | {
      type: "BIRTHDAY_REWARD";
      firstName: string;
      reward: RewardTerms;
    }
  | {
      type: "REWARD_EXPIRING_7_DAYS";
      reward: RewardTerms;
    }
  | {
      type: "STAMPS_EXPIRING_30_DAYS";
      expiresAt: Date;
    };

export type LoyaltyWaiaTemplate = {
  template: string;
  language: "es_CO";
  components: WaiaTemplateComponent[];
};

function formatDate(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error("LOYALTY_WAIA_INVALID_EXPIRATION");
  }

  return new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Bogota",
  })
    .format(value)
    .replace(/[\u00A0\u202F]/g, " ");
}

function formatAmount(value: number): string {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 2_147_483_647) {
    throw new Error("LOYALTY_WAIA_INVALID_AMOUNT");
  }

  // Currency suffix is already present in the approved template.
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatDiscount(value: number): string {
  if (!Number.isSafeInteger(value) || value < 1 || value > 99) {
    throw new Error("LOYALTY_WAIA_INVALID_DISCOUNT");
  }

  return value.toString();
}

function buildTemplate(
  template: string,
  parameters: string[] = [],
): LoyaltyWaiaTemplate {
  return {
    template,
    language: "es_CO",
    components:
      parameters.length === 0
        ? []
        : [
            {
              type: "body",
              parameters: parameters.map((text) => ({
                type: "text",
                text,
              })),
            },
          ],
  };
}

// Map structured Rewards data to approved Meta templates.
// Never derive financial terms from rendered notification text.

export function buildLoyaltyWaiaTemplate(
  input: LoyaltyWaiaTemplateInput,
): LoyaltyWaiaTemplate {
  switch (input.type) {
    case "WELCOME":
      return buildTemplate("teff_rewards_bienvenida");

    case "REWARD_UNLOCKED": {
      const { reward } = input;

      // The approved template contains fixed financial terms.
      // Reject mismatches instead of advertising an incorrect benefit.
      if (
        reward.requiredStamps !== 5 ||
        reward.discountPercent !== 20 ||
        reward.maximumDiscount !== 40_000 ||
        reward.minimumPurchase !== 60_000
      ) {
        throw new Error("LOYALTY_WAIA_TEMPLATE_TERMS_MISMATCH");
      }

      return buildTemplate("teff_rewards_recompensa_disponible", [
        formatDate(reward.expiresAt),
      ]);
    }

    case "BIRTHDAY_REWARD": {
      const { reward } = input;
      if (
        reward.discountPercent !== BIRTHDAY_REWARD_TERMS.discountPercent ||
        reward.maximumDiscount !== BIRTHDAY_REWARD_TERMS.maximumDiscount ||
        reward.minimumPurchase !== BIRTHDAY_REWARD_TERMS.minimumPurchase
      ) {
        throw new Error("LOYALTY_WAIA_TEMPLATE_TERMS_MISMATCH");
      }

      return buildTemplate("teff_rewards_cumpleanos", [
        input.firstName,
        formatDate(reward.expiresAt),
      ]);
    }

    case "REWARD_EXPIRING_7_DAYS": {
      const { reward } = input;

      return buildTemplate("teff_rewards_recompensa_por_vencer", [
        formatDiscount(reward.discountPercent),
        formatAmount(reward.maximumDiscount),
        formatAmount(reward.minimumPurchase),
        formatDate(reward.expiresAt),
      ]);
    }

    case "STAMPS_EXPIRING_30_DAYS":
      return buildTemplate("teff_rewards_sellos_por_vencer", [
        formatDate(input.expiresAt),
      ]);

    default: {
      const exhaustive: never = input;

      void exhaustive;

      throw new Error("LOYALTY_WAIA_UNSUPPORTED_TEMPLATE");
    }
  }
}
