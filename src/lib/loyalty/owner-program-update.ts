import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { loadLoyaltyProgram } from "./program-repository";
import { validateLoyaltyConfig } from "./validate-config";
import { appendLoyaltyAudit } from "./audit-repository";
import { prioritizeLoyaltyWalletProgramReconciliation } from "./wallet-program-reconciliation";
import { assertLocalLegalVersionDatabase } from "./legal-local-database";
import {
  parseEditableRewardsSettings,
  pickEditableRewardsSettings,
  getChangedRewardsFields,
} from "./owner-program-settings";
import { validateCompleteRewardsTermsConsistency } from "./published-terms";

type UpdateInput = {
  actorUserId: number;
  expectedVersion: number;
  settings: unknown;
  reason: unknown;
};

function reject(code: string, message: string) {
  return {
    success: false as const,
    code,
    message,
  };
}

export async function updateOwnerRewardsProgram(
  tx: Prisma.TransactionClient,
  input: UpdateInput,
) {
  // Verify the administrative actor.

  if (
    !Number.isSafeInteger(input.actorUserId) ||
    input.actorUserId <= 0 ||
    input.actorUserId > 2_147_483_647
  ) {
    return reject(
      "NOT_AUTHORIZED",
      "No tienes autorización para modificar el programa.",
    );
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
    !Number.isSafeInteger(input.expectedVersion) ||
    input.expectedVersion <= 0 ||
    input.expectedVersion >= 2_147_483_647
  ) {
    return reject(
      "INVALID_VERSION",
      "La versión de la configuración no es válida.",
    );
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 1000
  ) {
    return reject("INVALID_REASON", "Debes indicar el motivo del cambio.");
  }

  const reason = input.reason.trim();

  const settings = parseEditableRewardsSettings(input.settings);

  if (!settings) {
    return reject(
      "INVALID_SETTINGS",
      "Los valores de configuración no son válidos.",
    );
  }

  // Acquire the exclusive program lock.

  const configuration = await loadLoyaltyProgram(tx, "EXCLUSIVE");

  if (!configuration.success) {
    return reject("PROGRAM_NOT_CONFIGURED", configuration.message);
  }

  const current = configuration.data;

  // Prevent stale browser tabs from overwriting changes.

  if (current.version !== input.expectedVersion) {
    return reject(
      "VERSION_CONFLICT",
      "La configuración cambió. Actualiza la página antes de continuar.",
    );
  }

  const previous = pickEditableRewardsSettings(current);

  const changedFields = getChangedRewardsFields(previous, settings);

  // Identical settings require no database writes.

  if (changedFields.length === 0) {
    return {
      success: true as const,
      changed: false,
      version: current.version,
      settings: previous,
      changedFields,
    };
  }

  const nextVersion = current.version + 1;

  const proposed = {
    ...current,
    ...settings,
    version: nextVersion,
  };

  const termsValidation = validateCompleteRewardsTermsConsistency(
    proposed,
    process.env.TEFF_LOYALTY_TERMS_VERSION,
    process.env.TEFF_LOYALTY_PRIVACY_VERSION,
  );

  if (!termsValidation.valid) {
    return reject(termsValidation.code, termsValidation.message);
  }

  await assertLocalLegalVersionDatabase(tx, termsValidation.termsVersion);

  const validation = validateLoyaltyConfig(proposed);

  if (!validation.valid) {
    return {
      ...reject(
        "INVALID_CONFIGURATION",
        "La configuración propuesta no cumple las reglas del programa.",
      ),

      errors: validation.errors,
    };
  }

  // Update explicitly permitted fields only.
  // Existing rewards and financial records remain unchanged.

  const updated = await tx.loyaltyProgram.updateMany({
    where: {
      id: current.id,
      version: current.version,
    },

    data: {
      ...settings,
      version: nextVersion,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_PROGRAM_UPDATE_CONFLICT");
  }

  const persisted = await tx.loyaltyProgram.findUniqueOrThrow({
    where: {
      id: current.id,
    },
  });

  const persistedSettings = pickEditableRewardsSettings(persisted);

  if (
    persisted.version !== nextVersion ||
    getChangedRewardsFields(persistedSettings, settings).length !== 0 ||
    persisted.status !== current.status
  ) {
    throw new Error("LOYALTY_PROGRAM_UPDATE_MISMATCH");
  }

  // Record the configuration change in the same transaction.

  const audit = await appendLoyaltyAudit(tx, {
    action: "PROGRAM_UPDATED",

    actorUserId: actor.id,

    entityType: "LoyaltyProgram",
    entityId: current.id,

    description:
      "Actualización administrativa de la configuración de TEFF Rewards.",

    reason,

    previousState: {
      ...previous,
      version: current.version,
    },

    newState: {
      ...persistedSettings,
      version: nextVersion,
    },

    metadata: {
      changedFieldCount: changedFields.length,
      termsVersion: termsValidation.termsVersion,
    },

    programVersion: nextVersion,

    idempotencyKey: `loyalty-audit:program-version:${nextVersion}`,
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_PROGRAM_UPDATE_AUDIT_CONFLICT");
  }

  // Reconcile existing Wallet passes against the new settings.
  await prioritizeLoyaltyWalletProgramReconciliation(tx, new Date());

  return {
    success: true as const,
    changed: true,
    version: nextVersion,
    settings: persistedSettings,
    changedFields,
  };
}
