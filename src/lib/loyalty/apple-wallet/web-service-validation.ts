export const APPLE_WALLET_WEB_SERVICE_LIMITS = {
  deviceIdentifierMaxLength: 256,

  pushTokenMaxLength: 512,

  registrationBodyMaxBytes: 4096,
} as const;

// Device identifiers are opaque, case-sensitive values.
// Never trim, normalize or transform them.
export function isValidAppleWalletDeviceIdentifier(
  value: unknown,
): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= APPLE_WALLET_WEB_SERVICE_LIMITS.deviceIdentifierMaxLength &&
    /^[A-Za-z0-9._~-]+$/.test(value)
  );
}

// Treat Apple push tokens as opaque values.
// Do not assume a fixed token length.
export function isValidAppleWalletPushToken(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= APPLE_WALLET_WEB_SERVICE_LIMITS.pushTokenMaxLength &&
    /^[\x21-\x7E]+$/.test(value)
  );
}

type AppleWalletRegistrationPayload = {
  pushToken: string;
};

// Accept only the required registration information.
export function parseAppleWalletRegistrationPayload(
  payload: unknown,
): AppleWalletRegistrationPayload | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }

  const body = payload as Record<string, unknown>;

  if (
    !Object.hasOwn(body, "pushToken") ||
    !isValidAppleWalletPushToken(body.pushToken)
  ) {
    return null;
  }

  return {
    pushToken: body.pushToken,
  };
}

// Enforce the byte limit while streaming, including requests without a length header.
async function readBoundedAppleWalletJson(
  request: Request,
  maxBytes: number,
): Promise<unknown> {
  const contentType = request.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();

  if (contentType !== "application/json") {
    return null;
  }

  const contentLength = request.headers.get("content-length");

  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      return null;
    }

    const length = Number(contentLength);

    if (!Number.isSafeInteger(length) || length > maxBytes) {
      return null;
    }
  }

  if (!request.body) {
    return null;
  }

  const reader = request.body.getReader();

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      totalBytes += value.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel();
        return null;
      }

      chunks.push(value);
    }

    const body = Buffer.concat(chunks);

    const text = new TextDecoder("utf-8", {
      fatal: true,
    }).decode(body);

    return JSON.parse(text);
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function readAppleWalletRegistrationBody(
  request: Request,
): Promise<AppleWalletRegistrationPayload | null> {
  const payload = await readBoundedAppleWalletJson(
    request,
    APPLE_WALLET_WEB_SERVICE_LIMITS.registrationBodyMaxBytes,
  );

  return parseAppleWalletRegistrationPayload(payload);
}

export async function readAppleWalletDiagnosticEntryCount(
  request: Request,
): Promise<number | null> {
  const payload = await readBoundedAppleWalletJson(request, 8 * 1024);

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }

  const body = payload as Record<string, unknown>;
  const { logs } = body;

  if (
    !Object.hasOwn(body, "logs") ||
    !Array.isArray(logs) ||
    logs.length > 32 ||
    !logs.every((entry: unknown) => typeof entry === "string")
  ) {
    return null;
  }

  return logs.length;
}
