import { getWaiaConnectionConfig } from "./waia-config";

const WAIA_MESSAGES_URL = "https://api.waiaconnect.com/v1/messages";

const WAIA_REQUEST_TIMEOUT_MS = 10_000;

export type WaiaTextParameter = {
  type: "text";
  text: string;
};

export type WaiaTemplateComponent =
  | {
      type: "body" | "header";
      parameters: WaiaTextParameter[];
    }
  | {
      type: "button";
      sub_type: "url";
      index: string;
      parameters: WaiaTextParameter[];
    };

export type WaiaTemplateMessageInput = {
  phone: string;
  template: string;
  language?: string;
  idempotencyKey: string;
  components: WaiaTemplateComponent[];
};

export type WaiaAcceptedMessage = {
  providerMessageId: string;
  status: "ACCEPTED";
};

export class WaiaRequestError extends Error {
  constructor(
    public readonly code: string,
    public readonly httpStatus: number | null,
    public readonly outcomeUncertain: boolean,
  ) {
    super(code);
    this.name = "WaiaRequestError";
  }
}

// Submit a template to WAIA.
// Acceptance does not establish WhatsApp delivery.
export async function sendWaiaTemplate(
  input: WaiaTemplateMessageInput,
): Promise<WaiaAcceptedMessage> {
  const config = getWaiaConnectionConfig();

  if (
    !/^\+[1-9]\d{7,14}$/.test(input.phone) ||
    !/^[a-z0-9_]{1,512}$/.test(input.template) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      input.idempotencyKey,
    )
  ) {
    throw new WaiaRequestError("WAIA_INVALID_MESSAGE_INPUT", null, false);
  }

  let response: Response;

  try {
    response = await fetch(WAIA_MESSAGES_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        connectionId: config.connectionId,
        to: input.phone.slice(1),
        type: "template",
        template: {
          name: input.template,
          language: input.language ?? config.language,
          components: input.components,
        },
      }),
      signal: AbortSignal.timeout(WAIA_REQUEST_TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    // The provider may have accepted the request
    // before the connection failed.
    throw new WaiaRequestError("WAIA_REQUEST_OUTCOME_UNCERTAIN", null, true);
  }

  if (response.status !== 200 && response.status !== 202) {
    const uncertain = response.status >= 500 || response.status === 408;

    throw new WaiaRequestError(
      `WAIA_HTTP_${response.status}`,
      response.status,
      uncertain,
    );
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new WaiaRequestError("WAIA_INVALID_RESPONSE", response.status, true);
  }

  if (
    !payload ||
    typeof payload !== "object" ||
    !("id" in payload) ||
    typeof payload.id !== "string" ||
    !/^msg_[a-zA-Z0-9-]{16,100}$/.test(payload.id) ||
    !("status" in payload) ||
    typeof payload.status !== "string" ||
    !["queued", "sending", "sent", "delivered", "read"].includes(payload.status)
  ) {
    throw new WaiaRequestError(
      "WAIA_INVALID_MESSAGE_RESPONSE",
      response.status,
      true,
    );
  }

  return {
    providerMessageId: payload.id,
    status: "ACCEPTED",
  };
}
