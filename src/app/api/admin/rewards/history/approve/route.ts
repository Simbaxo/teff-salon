import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import { Prisma } from "@/generated/prisma/client";

import { approveOwnerHistoricalImport } from "@/lib/loyalty/owner-historical-approval";

import { isValidLoyaltyCalendarDate } from "@/lib/loyalty/dates";

import { getTeffToday, getTeffDayStart } from "@/lib/datetime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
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

// Temporary local-only protection.
// Remove only after production readiness approval.

function isLocalHistoricalEnvironment(): boolean {
  if (process.env.NODE_ENV !== "development") {
    return false;
  }

  try {
    const url = new URL(process.env.DATABASE_URL ?? "");

    return (
      url.protocol === "postgresql:" &&
      url.hostname === "127.0.0.1" &&
      url.port === "5433" &&
      url.username === "teff_local" &&
      url.pathname === "/teff_rewards_history_test"
    );
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const session = await auth();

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

  if (!isLocalHistoricalEnvironment()) {
    return failure(
      "IMPORT_APPROVAL_PROTECTED",
      "La aprobación todavía está protegida.",
      403,
    );
  }

  // Reject requests originating outside
  // the isolated development application.

  const origin = request.headers.get("origin");

  if (
    origin !== "http://localhost:3103" ||
    process.env.TEFF_LOYALTY_PUBLIC_ORIGIN !== origin
  ) {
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

  const requiredFields = [
    "expectedVersion",
    "launchDate",
    "previewHash",
    "reason",
    "confirmed",
  ];

  const allowedFields = [...requiredFields, "replacementImportId"];

  if (
    requiredFields.some(
      (key) => !Object.prototype.hasOwnProperty.call(input, key),
    ) ||
    Object.keys(input).some((key) => !allowedFields.includes(key))
  ) {
    return failure(
      "INVALID_REQUEST",
      "La solicitud contiene campos no permitidos.",
    );
  }

  const {
    expectedVersion,
    launchDate,
    previewHash,
    reason,
    confirmed,
    replacementImportId,
  } = input;

  if (
    replacementImportId !== undefined &&
    (typeof replacementImportId !== "number" ||
      !Number.isSafeInteger(replacementImportId) ||
      replacementImportId <= 0 ||
      replacementImportId > 2_147_483_647)
  ) {
    return failure(
      "INVALID_REPLACEMENT",
      "La importación seleccionada no es válida.",
    );
  }

  if (
    typeof expectedVersion !== "number" ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion <= 0 ||
    expectedVersion >= 2_147_483_647
  ) {
    return failure("INVALID_VERSION", "La versión del programa no es válida.");
  }

  // Final approval requires a closed historical
  // window and the current local launch date.

  if (
    typeof launchDate !== "string" ||
    !isValidLoyaltyCalendarDate(launchDate) ||
    launchDate !== getTeffToday()
  ) {
    return failure(
      "INVALID_LAUNCH_DATE",
      "La aprobación debe realizarse en la fecha prevista de lanzamiento.",
      409,
    );
  }

  if (typeof previewHash !== "string" || !/^[a-f0-9]{64}$/.test(previewHash)) {
    return failure("INVALID_PREVIEW", "La vista previa no es válida.");
  }

  if (
    typeof reason !== "string" ||
    reason.trim().length === 0 ||
    reason.trim().length > 1000
  ) {
    return failure(
      "INVALID_REASON",
      "Debes indicar el motivo de la aprobación.",
    );
  }

  if (confirmed !== true) {
    return failure("CONFIRMATION_REQUIRED", "Debes confirmar la aprobación.");
  }

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        // Verify the actual connected database,
        // not only the configured connection URL.

        const databases = await tx.$queryRaw<{ database: string }[]>`
          SELECT current_database() AS database
        `;

        if (
          databases.length !== 1 ||
          databases[0].database !== "teff_rewards_history_test"
        ) {
          throw new Error("LOYALTY_HISTORICAL_DATABASE_BOUNDARY");
        }

        return approveOwnerHistoricalImport(tx, {
          actorUserId,

          expectedVersion,

          plannedLaunchAt: getTeffDayStart(launchDate),

          previewHash,

          reason: reason.trim(),

          confirmed: true,
          replacementImportId,
        });
      },

      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

        maxWait: 5000,
        timeout: 30000,
      },
    );

    if (!result.success) {
      const status = ["NOT_AUTHORIZED", "IMPORT_APPROVAL_PROTECTED"].includes(
        result.code,
      )
        ? 403
        : [
              "VERSION_CONFLICT",
              "PREVIEW_CHANGED",
              "PROGRAM_NOT_CONFIGURED",
              "PROGRAM_NOT_DRAFT",
              "IMPORT_ALREADY_COMPLETED",
              "IMPORT_ALREADY_APPROVED",
              "INVALID_REPLACEMENT",
              "IMPORT_INCONSISTENT",
              "IMPORT_REPLACEMENT_BLOCKED",
              "HISTORICAL_WINDOW_NOT_CLOSED",
            ].includes(result.code)
          ? 409
          : 400;

      return json(result, status);
    }

    return json(result);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2034", "P2002"].includes(error.code)
    ) {
      return failure(
        "CONCURRENT_REQUEST",
        "La importación cambió. Actualiza la página y genera una nueva vista previa.",
        409,
      );
    }

    console.error(
      "TEFF historical import approval:",
      error instanceof Error ? error.name : "Unknown error",
    );

    return failure(
      "IMPORT_APPROVAL_FAILED",
      "No se pudo aprobar la importación histórica.",
      500,
    );
  }
}
