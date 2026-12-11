import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getRewardsLaunchBlockers } from "./owner-program-launch";
import { loadLoyaltyProgram } from "./program-repository";
import { validateLoyaltyConfig } from "./validate-config";
import { appendLoyaltyAudit } from "./audit-repository";
import { prioritizeLoyaltyWalletProgramReconciliation } from "./wallet-program-reconciliation";

type LifecycleInput = {
  actorUserId: number;
  expectedVersion: number;
  action: unknown;
  reason: unknown;
};

function reject(code: string, message: string) {
  return {
    success: false as const,
    code,
    message,
  };
}

function isValidId(value: number) {
  return Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;
}

export async function updateOwnerRewardsLifecycle(
  tx: Prisma.TransactionClient,
  input: LifecycleInput,
) {
  // Verify the authenticated administrative actor.

  if (!isValidId(input.actorUserId)) {
    return reject("NOT_AUTHORIZED", "Acceso denegado.");
  }

  const actor = await tx.user.findUnique({
    where: {
      id: input.actorUserId,
    },

    select: {
      id: true,
      role: true,
      active: true,
    },
  });

  if (!actor || !actor.active || actor.role !== "OWNER") {
    return reject(
      "NOT_AUTHORIZED",
      "No tienes autorización para modificar el programa.",
    );
  }

  if (
    input.action !== "LAUNCH" &&
    input.action !== "PAUSE" &&
    input.action !== "RESUME"
  ) {
    return reject("INVALID_ACTION", "La acción solicitada no está permitida.");
  }

  if (
    !isValidId(input.expectedVersion) ||
    input.expectedVersion >= 2_147_483_647
  ) {
    return reject("INVALID_VERSION", "La versión del programa no es válida.");
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 1000
  ) {
    return reject(
      "INVALID_REASON",
      "Debes indicar el motivo del cambio de estado.",
    );
  }

  const reason = input.reason.trim();

  // Prevent concurrent loyalty operations
  // during the program status transition.

  const configuration = await loadLoyaltyProgram(tx, "EXCLUSIVE");

  if (!configuration.success) {
    return reject("PROGRAM_NOT_CONFIGURED", configuration.message);
  }

  const current = configuration.data;

  if (current.version !== input.expectedVersion) {
    return reject(
      "VERSION_CONFLICT",
      "El programa cambió. Actualiza la página antes de continuar.",
    );
  }

  const isLaunching = input.action === "LAUNCH";
  const isPausing = input.action === "PAUSE";

  if (
    (isLaunching && current.status !== "DRAFT") ||
    (isPausing && current.status !== "ACTIVE") ||
    (input.action === "RESUME" && current.status !== "PAUSED")
  ) {
    return reject(
      "INVALID_TRANSITION",
      "El estado actual no permite realizar esta acción.",
    );
  }

  const now = new Date();

  if (isLaunching) {
    if (current.launchedAt !== null || current.pausedAt !== null) {
      return reject(
        "INVALID_LIFECYCLE",
        "El borrador ya tiene fechas de lanzamiento o pausa.",
      );
    }

    const [blocker] = getRewardsLaunchBlockers(current, now);
    if (blocker) {
      return reject("ACTIVATION_PROTECTED", blocker);
    }
  } else if (
    !current.launchedAt ||
    !Number.isFinite(current.launchedAt.getTime()) ||
    current.launchedAt > now ||
    (current.status === "PAUSED" &&
      (!current.pausedAt ||
        !Number.isFinite(current.pausedAt.getTime()) ||
        current.pausedAt < current.launchedAt ||
        current.pausedAt > now))
  ) {
    return reject("INVALID_LIFECYCLE", "Las fechas del programa no son válidas.");
  }

  const nextStatus = isPausing ? ("PAUSED" as const) : ("ACTIVE" as const);
  const nextVersion = current.version + 1;
  const nextLaunchedAt = isLaunching ? now : current.launchedAt;
  const nextPausedAt = isPausing ? now : current.pausedAt;

  const proposed = {
    ...current,
    status: nextStatus,
    launchedAt: nextLaunchedAt,
    pausedAt: nextPausedAt,
    version: nextVersion,
  };

  if (!validateLoyaltyConfig(proposed).valid) {
    return reject(
      "INVALID_CONFIGURATION",
      "La configuración del programa no es válida.",
    );
  }

  // Update only lifecycle fields.
  // No rewards, stamps or financial records are changed.

  const updated = await tx.loyaltyProgram.updateMany({
    where: {
      id: current.id,
      version: current.version,
      status: current.status,
    },

    data: {
      status: nextStatus,
      launchedAt: nextLaunchedAt,
      pausedAt: nextPausedAt,
      version: nextVersion,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_LIFECYCLE_UPDATE_CONFLICT");
  }

  const persisted = await tx.loyaltyProgram.findUniqueOrThrow({
    where: {
      id: current.id,
    },
  });

  // Verify the persisted lifecycle transition.

  if (
    persisted.status !== nextStatus ||
    persisted.version !== nextVersion ||
    persisted.launchedAt?.getTime() !== nextLaunchedAt?.getTime() ||
    persisted.pausedAt?.getTime() !== nextPausedAt?.getTime()
  ) {
    throw new Error("LOYALTY_LIFECYCLE_UPDATE_MISMATCH");
  }

  const audit = await appendLoyaltyAudit(tx, {
    action: isPausing ? "PROGRAM_PAUSED" : "PROGRAM_ACTIVATED",

    actorUserId: actor.id,

    entityType: "LoyaltyProgram",
    entityId: current.id,

    description: isPausing
      ? "Pausa administrativa del programa TEFF Rewards."
      : isLaunching
        ? "Lanzamiento inicial del programa TEFF Rewards."
        : "Reanudación administrativa del programa TEFF Rewards.",

    reason,

    previousState: {
      status: current.status,
      version: current.version,

      launchedAt: current.launchedAt?.toISOString() ?? null,

      pausedAt: current.pausedAt?.toISOString() ?? null,
    },

    newState: {
      status: persisted.status,
      version: persisted.version,

      launchedAt: persisted.launchedAt?.toISOString() ?? null,

      pausedAt: persisted.pausedAt?.toISOString() ?? null,
    },

    metadata: {
      operation: input.action,

      initialActivation: isLaunching,

      existingRewardsModified: false,

      expirationDatesExtended: false,
    },

    programVersion: nextVersion,

    idempotencyKey: `loyalty-audit:program-version:${nextVersion}`,
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_LIFECYCLE_AUDIT_CONFLICT");
  }

  // Prioritize Wallet updates after a verified status change.
  await prioritizeLoyaltyWalletProgramReconciliation(tx, now);

  return {
    success: true as const,

    status: persisted.status,

    version: persisted.version,

    launchedAt: persisted.launchedAt?.toISOString() ?? null,

    pausedAt: persisted.pausedAt?.toISOString() ?? null,

    message: isPausing
      ? "TEFF Rewards ha sido pausado correctamente."
      : isLaunching
        ? "TEFF Rewards se lanzó correctamente."
        : "TEFF Rewards ha sido reanudado correctamente.",
  };
}
