import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import { Prisma } from "@/generated/prisma/client";

import { updateOwnerRewardsLifecycle } from "@/lib/loyalty/owner-program-lifecycle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "no-store",
};

function json(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers,
  });
}

function failure(code: string, message: string, status = 400) {
  return json(
    {
      success: false,
      code,
      message,
    },
    status,
  );
}

function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");

  const configuredOrigin = process.env.TEFF_LOYALTY_PUBLIC_ORIGIN;

  if (!origin || !configuredOrigin) {
    return false;
  }

  try {
    const allowed = new URL(configuredOrigin);

    if (
      process.env.NODE_ENV === "production" &&
      allowed.protocol !== "https:"
    ) {
      return false;
    }

    return origin === allowed.origin;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const session = await auth();

  // Require an authenticated OWNER session.

  if (session?.user?.role !== "OWNER") {
    return failure("NOT_AUTHORIZED", "Acceso denegado.", 403);
  }

  const actorUserId = Number(session.user.id);

  if (
    !Number.isSafeInteger(actorUserId) ||
    actorUserId <= 0 ||
    actorUserId > 2_147_483_647
  ) {
    return failure(
      "NOT_AUTHORIZED",
      "La sesión administrativa no es válida.",
      403,
    );
  }

  // Reject cross-origin requests.

  if (!isAllowedOrigin(request)) {
    return failure("INVALID_ORIGIN", "Origen de solicitud no válido.", 403);
  }

  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
    return failure(
      "INVALID_CONTENT_TYPE",
      "Formato de solicitud no válido.",
      415,
    );
  }

  let body: unknown;

  try {
    const raw = await request.text();

    if (Buffer.byteLength(raw, "utf8") > 8192) {
      return failure(
        "REQUEST_TOO_LARGE",
        "La solicitud supera el tamaño permitido.",
        413,
      );
    }

    body = JSON.parse(raw);
  } catch {
    return failure("INVALID_REQUEST", "Solicitud no válida.");
  }

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return failure("INVALID_REQUEST", "Solicitud no válida.");
  }

  const input = body as Record<string, unknown>;

  const allowedFields = ["expectedVersion", "action", "reason"];

  if (
    Object.keys(input).length !== allowedFields.length ||
    Object.keys(input).some((key) => !allowedFields.includes(key)) ||
    typeof input.expectedVersion !== "number"
  ) {
    return failure(
      "INVALID_REQUEST",
      "La solicitud contiene campos no permitidos.",
    );
  }

  if (
    input.action !== "LAUNCH" &&
    input.action !== "PAUSE" &&
    input.action !== "RESUME"
  ) {
    return failure("INVALID_ACTION", "La acción solicitada no está permitida.");
  }

  const expectedVersion = input.expectedVersion;

  try {
    const result = await prisma.$transaction(
      (tx) =>
        updateOwnerRewardsLifecycle(tx, {
          actorUserId,
          expectedVersion,
          action: input.action,
          reason: input.reason,
        }),

      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

        maxWait: 5000,
        timeout: 10000,
      },
    );

    if (!result.success) {
      const status =
        result.code === "NOT_AUTHORIZED"
          ? 403
          : [
                "VERSION_CONFLICT",
                "PROGRAM_NOT_CONFIGURED",
                "ACTIVATION_PROTECTED",
                "INVALID_TRANSITION",
                "INVALID_LIFECYCLE",
              ].includes(result.code)
            ? 409
            : 400;

      return json(result, status);
    }

    return json(result);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      return failure(
        "CONCURRENT_REQUEST",
        "El programa está siendo actualizado. Recarga la página e inténtalo nuevamente.",
        409,
      );
    }

    console.error(
      "TEFF Rewards lifecycle update:",
      error instanceof Error ? error.name : "Unknown error",
    );

    return failure(
      "UPDATE_FAILED",
      "No se pudo cambiar el estado del programa.",
      500,
    );
  }
}
