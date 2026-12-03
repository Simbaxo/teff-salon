type WaiaTemplateType =
  | "BOOKING_CONFIRMATION"
  | "APPOINTMENT_REMINDER"
  | "APPOINTMENT_CANCELLATION"
  | "APPOINTMENT_RESCHEDULE";

type WaiaConnectionConfig = {
  apiKey: string;
  connectionId: string;
  language: string;
};

type WaiaConfig = WaiaConnectionConfig & {
  templates: Record<WaiaTemplateType, string>;
};

type WaiaAuthenticationConfig = WaiaConnectionConfig & {
  template: string;
};

// Shared connection settings for all WAIA integrations.
export function getWaiaConnectionConfig(): WaiaConnectionConfig {
  const apiKey = process.env.WAIA_API_KEY?.trim();
  const connectionId = process.env.WAIA_CONNECTION_ID?.trim();

  if (!apiKey || !apiKey.startsWith("wc_live_")) {
    throw new Error("WAIA_API_KEY_NOT_CONFIGURED");
  }

  if (!connectionId || !connectionId.startsWith("conn_")) {
    throw new Error("WAIA_CONNECTION_NOT_CONFIGURED");
  }

  return {
    apiKey,
    connectionId,
    language: process.env.WAIA_TEMPLATE_LANGUAGE?.trim() || "es_CO",
  };
}

// Appointment messaging configuration.
// Preserve compatibility with the existing WhatsApp worker.
export function getWaiaConfig(): WaiaConfig {
  const connection = getWaiaConnectionConfig();

  const templates = {
    BOOKING_CONFIRMATION: process.env.WAIA_TEMPLATE_CONFIRMATION,
    APPOINTMENT_REMINDER: process.env.WAIA_TEMPLATE_REMINDER,
    APPOINTMENT_CANCELLATION: process.env.WAIA_TEMPLATE_CANCELLATION,
    APPOINTMENT_RESCHEDULE: process.env.WAIA_TEMPLATE_RESCHEDULE,
  };

  if (
    !templates.BOOKING_CONFIRMATION ||
    !templates.APPOINTMENT_REMINDER ||
    !templates.APPOINTMENT_CANCELLATION ||
    !templates.APPOINTMENT_RESCHEDULE
  ) {
    throw new Error("WAIA_TEMPLATES_NOT_CONFIGURED");
  }

  return {
    ...connection,
    templates: {
      BOOKING_CONFIRMATION: templates.BOOKING_CONFIRMATION,
      APPOINTMENT_REMINDER: templates.APPOINTMENT_REMINDER,
      APPOINTMENT_CANCELLATION: templates.APPOINTMENT_CANCELLATION,
      APPOINTMENT_RESCHEDULE: templates.APPOINTMENT_RESCHEDULE,
    },
  };
}

// Rewards authentication is independent of appointment templates.
export function getWaiaAuthenticationConfig(): WaiaAuthenticationConfig {
  const connection = getWaiaConnectionConfig();

  const template = process.env.WAIA_OTP_TEMPLATE?.trim();

  if (!template) {
    throw new Error("WAIA_OTP_TEMPLATE_NOT_CONFIGURED");
  }

  return {
    ...connection,
    template,
  };
}
