import type { LoyaltyNotificationType } from "@/generated/prisma/client";

type RewardDetails = {
  discountPercent: number;
  maximumDiscount: number;
  minimumPurchase: number;
  expiresAt: Date;
};

type NotificationTemplateInput =
  | {
      type: "WELCOME";
    }
  | {
      type: "STAMP_EARNED";
      availableStamps: number;
      stampsRequired: number;
    }
  | {
      type: "REWARD_UNLOCKED" | "BIRTHDAY_REWARD";
      reward: RewardDetails;
    }
  | {
      type: "REWARD_EXPIRING_7_DAYS" | "REWARD_EXPIRING_1_DAY";
      reward: RewardDetails;
    }
  | {
      type: "STAMPS_EXPIRING_30_DAYS";
      availableStamps: number;
      expiresAt: Date;
    };

export type LoyaltyNotificationTemplate = {
  type: LoyaltyNotificationType;
  title: string;
  message: string;
  actionUrl: string;
};

const REWARDS_URL = "https://teffbeauty.com/rewards";

const BOOKING_URL = "https://teffbeauty.com/book";

function money(value: number): string {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 2_147_483_647) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_AMOUNT");
  }

  return `$${value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")} COP`;
}

function formatDate(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_DATE");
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

function validateStampCount(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 2_147_483_647) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_STAMP_COUNT");
  }
}

function rewardDescription(reward: RewardDetails): string {
  if (
    !Number.isSafeInteger(reward.discountPercent) ||
    reward.discountPercent < 1 ||
    reward.discountPercent > 99
  ) {
    throw new Error("LOYALTY_INVALID_NOTIFICATION_DISCOUNT");
  }

  return (
    `${reward.discountPercent}% de descuento, ` +
    `hasta ${money(reward.maximumDiscount)}, ` +
    `en compras desde ${money(reward.minimumPurchase)}.`
  );
}

export function buildLoyaltyNotificationTemplate(
  input: NotificationTemplateInput,
): LoyaltyNotificationTemplate {
  switch (input.type) {
    case "WELCOME": {
      return {
        type: input.type,

        title: "¡Te damos la bienvenida a TEFF Rewards! 💚",

        message:
          "Tu fidelidad merece algo especial. " +
          "Descubre tu tarjeta digital, acumula sellos " +
          "y disfruta de beneficios exclusivos " +
          "en tus próximas visitas a TEFF.",

        actionUrl: REWARDS_URL,
      };
    }

    case "STAMP_EARNED": {
      validateStampCount(input.availableStamps);

      validateStampCount(input.stampsRequired);

      if (input.stampsRequired === 0) {
        throw new Error("LOYALTY_INVALID_NOTIFICATION_STAMP_TARGET");
      }

      const remaining = Math.max(
        0,
        input.stampsRequired - input.availableStamps,
      );

      const progress =
        remaining === 0
          ? "Consulta tus beneficios en tu tarjeta digital."
          : remaining === 1
            ? "¡Te falta solo 1 sello para tu próxima recompensa!"
            : `¡Te faltan ${remaining} sellos para tu próxima recompensa!`;

      return {
        type: input.type,

        title: "¡Sumaste un nuevo sello! ✨",

        message: "Gracias por elegirnos. " + progress,

        actionUrl: REWARDS_URL,
      };
    }

    case "BIRTHDAY_REWARD":
      return {
        type: input.type,
        title: "Tu regalo de cumpleaños en TEFF",
        message:
          `Celebra con ${input.reward.discountPercent}% de descuento, hasta ${money(input.reward.maximumDiscount)}, ` +
          `en una compra elegible desde ${money(input.reward.minimumPurchase)} antes de descuentos. ` +
          `Úsalo antes del ${formatDate(input.reward.expiresAt)}. No acumulable con otras promociones.`,
        actionUrl: REWARDS_URL,
      };

    case "REWARD_UNLOCKED": {
      return {
        type: input.type,

        title: "¡Recompensa desbloqueada! 🎁",

        message:
          "Tu fidelidad tiene premio. " +
          `Disfruta de un ${rewardDescription(input.reward)} ` +
          `Tu beneficio vence el ${formatDate(input.reward.expiresAt)}. ` +
          "¡Te esperamos en TEFF!",

        actionUrl: REWARDS_URL,
      };
    }

    case "REWARD_EXPIRING_7_DAYS": {
      return {
        type: input.type,

        title: "Tu recompensa está por vencer 💚",

        message:
          `Tu beneficio de ${rewardDescription(input.reward)} ` +
          `está disponible hasta el ${formatDate(input.reward.expiresAt)}. ` +
          "Reserva tu próxima cita y disfruta de tu recompensa.",

        actionUrl: BOOKING_URL,
      };
    }

    case "REWARD_EXPIRING_1_DAY": {
      return {
        type: input.type,

        title: "¡No dejes vencer tu recompensa!",

        message:
          `Aprovecha tu ${rewardDescription(input.reward)} ` +
          `Vence el ${formatDate(input.reward.expiresAt)}. ` +
          "Consulta tu tarjeta digital y reserva tu próxima visita.",

        actionUrl: REWARDS_URL,
      };
    }

    case "STAMPS_EXPIRING_30_DAYS": {
      validateStampCount(input.availableStamps);

      if (input.availableStamps === 0) {
        throw new Error("LOYALTY_NO_STAMPS_TO_NOTIFY");
      }

      const stamps =
        input.availableStamps === 1
          ? "1 sello acumulado"
          : `${input.availableStamps} sellos acumulados`;

      return {
        type: input.type,

        title: "¡Te extrañamos en TEFF! 💚",

        message:
          `Tienes ${stamps}. ` +
          `Tu saldo de sellos vence por inactividad el ${formatDate(input.expiresAt)}. ` +
          "Realiza una nueva compra elegible antes de esa fecha " +
          "para conservar tus sellos y seguir disfrutando de tus beneficios.",

        actionUrl: BOOKING_URL,
      };
    }

    default: {
      const exhaustive: never = input;

      throw new Error(
        `LOYALTY_UNKNOWN_NOTIFICATION_TEMPLATE:${String(exhaustive)}`,
      );
    }
  }
}
