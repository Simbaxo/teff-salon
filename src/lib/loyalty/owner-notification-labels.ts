import type {
  LoyaltyNotificationType,
  LoyaltyNotificationChannel,
  LoyaltyNotificationStatus,
} from "@/generated/prisma/client";

export const notificationTypeLabels = {
  WELCOME: "Bienvenida",
  STAMP_EARNED: "Nuevo sello",
  BIRTHDAY_REWARD: "Recompensa de cumpleaños",
  REWARD_UNLOCKED: "Recompensa desbloqueada",
  REWARD_EXPIRING_7_DAYS: "Recompensa por vencer (7 días)",
  REWARD_EXPIRING_1_DAY: "Recompensa por vencer (1 día)",
  STAMPS_EXPIRING_30_DAYS: "Sellos por vencer",
} satisfies Record<LoyaltyNotificationType, string>;

export const notificationChannelLabels = {
  DIGITAL_CARD: "Tarjeta digital",
  WHATSAPP: "WhatsApp",
} satisfies Record<LoyaltyNotificationChannel, string>;

export const notificationStatusLabels = {
  PENDING: "Pendiente",
  PROCESSING: "En proceso",
  ACCEPTED: "Aceptada por el proveedor",
  SENT: "Enviada",
  DELIVERED: "Entregada",
  READ: "Leída",
  FAILED: "Fallida",
  CANCELLED: "Cancelada",
} satisfies Record<LoyaltyNotificationStatus, string>;

export const notificationStatusStyles = {
  PENDING: "bg-amber-50 text-amber-800 border-amber-200",

  PROCESSING: "bg-blue-50 text-blue-800 border-blue-200",

  ACCEPTED: "bg-indigo-50 text-indigo-800 border-indigo-200",

  SENT: "bg-blue-50 text-blue-800 border-blue-200",

  DELIVERED: "bg-[#E8EDE3] text-[#254F3B] border-[#C5D2BF]",

  READ: "bg-[#E8EDE3] text-[#254F3B] border-[#C5D2BF]",

  FAILED: "bg-red-50 text-red-700 border-red-200",

  CANCELLED: "bg-neutral-100 text-neutral-600 border-neutral-200",
} satisfies Record<LoyaltyNotificationStatus, string>;

export type NotificationTypeFilter = "ALL" | LoyaltyNotificationType;

export type NotificationChannelFilter = "ALL" | LoyaltyNotificationChannel;

export type NotificationStatusFilter = "ALL" | LoyaltyNotificationStatus;

function resolveFilter<T extends string>(
  value: unknown,
  labels: Record<T, string>,
): T | "ALL" {
  if (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(labels, value)
  ) {
    return value as T;
  }

  return "ALL";
}

export function resolveNotificationType(
  value: unknown,
): NotificationTypeFilter {
  return resolveFilter(value, notificationTypeLabels);
}

export function resolveNotificationChannel(
  value: unknown,
): NotificationChannelFilter {
  return resolveFilter(value, notificationChannelLabels);
}

export function resolveNotificationStatus(
  value: unknown,
): NotificationStatusFilter {
  return resolveFilter(value, notificationStatusLabels);
}
const notificationFailureLabels: Record<string, string> = {
  PROVIDER_RATE_LIMITED: "El proveedor limitó temporalmente los envíos.",

  PROVIDER_TEMPORARY_ERROR: "Error temporal del proveedor.",

  PROVIDER_REJECTED: "El proveedor rechazó el mensaje.",

  WAIA_DELIVERY_FAILED: "WhatsApp no pudo entregar el mensaje.",

  WAIA_DELIVERY_HELD: "El proveedor retuvo el mensaje. Requiere revisión.",

  PROVIDER_TIMEOUT_UNCERTAIN:
    "No se pudo confirmar el envío. Requiere revisión antes de reenviar.",

  DELIVERY_CONFIGURATION_ERROR: "La configuración de envío no está disponible.",

  PROCESSING_TIMEOUT_UNCERTAIN:
    "El procesamiento fue interrumpido. No se puede confirmar el envío.",

  MAX_ATTEMPTS_EXHAUSTED: "Se alcanzó el máximo de intentos permitidos.",
};

const notificationCancellationLabels: Record<string, string> = {
  PROGRAM_INACTIVE: "El programa no está activo.",

  CHANNEL_DISABLED: "El canal de comunicación está deshabilitado.",

  MEMBERSHIP_UNAVAILABLE: "La membresía no está disponible.",

  CUSTOMER_CONSENT_WITHDRAWN:
    "El cliente retiró su autorización para recibir mensajes.",

  RECIPIENT_IDENTITY_CHANGED: "El número de celular del cliente cambió.",

  REWARD_UNAVAILABLE: "La recompensa ya no está disponible.",

  BIRTHDAY_FIRST_NAME_UNAVAILABLE:
    "El perfil del cliente no tiene un nombre válido para el saludo.",

  REWARD_EXPIRATION_CHANGED: "La fecha de vencimiento de la recompensa cambió.",

  STAMP_BALANCE_UNAVAILABLE: "El cliente no tiene sellos elegibles.",

  STAMP_EXPIRATION_CHANGED: "La vigencia de los sellos fue actualizada.",

  REMINDER_WINDOW_PASSED: "El período de envío del recordatorio finalizó.",

  REQUIRES_OWNER_REVIEW: "Los beneficios del cliente requieren revisión.",
};

function resolveDiagnostic(
  value: string | null,
  labels: Record<string, string>,
  fallback: string,
): string | null {
  if (!value) {
    return null;
  }

  if (Object.prototype.hasOwnProperty.call(labels, value)) {
    return labels[value];
  }

  return fallback;
}

export function getNotificationFailureDescription(
  value: string | null,
): string | null {
  return resolveDiagnostic(
    value,
    notificationFailureLabels,
    "Error de procesamiento. Requiere revisión.",
  );
}

export function getNotificationCancellationDescription(
  value: string | null,
): string | null {
  return resolveDiagnostic(
    value,
    notificationCancellationLabels,
    "Notificación cancelada. Requiere revisión.",
  );
}
