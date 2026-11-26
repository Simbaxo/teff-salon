import "server-only";

import type { Prisma } from "@/generated/prisma/client";

import { loadOwnerHistoricalPreview } from "./owner-historical-preview";

import { appendLoyaltyAudit } from "./audit-repository";

import { getLoyaltyLocalDate } from "./dates";

const MAX_DATABASE_INTEGER = 2_147_483_647;

type ApprovalInput = {
  actorUserId: number;
  expectedVersion: number;
  plannedLaunchAt: Date;
  previewHash: string;
  reason: unknown;
  confirmed: boolean;
  replacementImportId?: number;
};

function reject(code: string, message: string) {
  return {
    success: false as const,
    code,
    message,
  };
}

function isValidId(value: number) {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_INTEGER
  );
}

export async function approveOwnerHistoricalImport(
  tx: Prisma.TransactionClient,
  input: ApprovalInput,
) {
  // Production approval remains protected
  // until financial correction verification
  // and launch safeguards are completed.

  if (process.env.NODE_ENV !== "development") {
    return reject(
      "IMPORT_APPROVAL_PROTECTED",
      "La aprobación requiere completar las verificaciones de lanzamiento.",
    );
  }

  if (!isValidId(input.actorUserId)) {
    return reject("NOT_AUTHORIZED", "Acceso denegado.");
  }

  if (
    !isValidId(input.expectedVersion) ||
    input.expectedVersion >= MAX_DATABASE_INTEGER
  ) {
    return reject("INVALID_VERSION", "La versión del programa no es válida.");
  }

  if (input.confirmed !== true) {
    return reject(
      "CONFIRMATION_REQUIRED",
      "Debes confirmar la aprobación de la importación.",
    );
  }

  if (
    typeof input.reason !== "string" ||
    input.reason.trim().length === 0 ||
    input.reason.trim().length > 1000
  ) {
    return reject(
      "INVALID_REASON",
      "Debes indicar el motivo de la aprobación.",
    );
  }

  if (
    typeof input.previewHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(input.previewHash)
  ) {
    return reject("INVALID_PREVIEW", "La vista previa no es válida.");
  }

  const now = new Date();

  if (
    !(input.plannedLaunchAt instanceof Date) ||
    !Number.isFinite(input.plannedLaunchAt.getTime()) ||
    getLoyaltyLocalDate(input.plannedLaunchAt) < getLoyaltyLocalDate(now)
  ) {
    return reject(
      "INVALID_LAUNCH_DATE",
      "La fecha prevista de lanzamiento no es válida.",
    );
  }

  const reason = input.reason.trim();

  // Rebuild the preview using trusted database
  // evidence under an exclusive program lock.
  //
  // The preview service also verifies that
  // the authenticated OWNER is still active.

  const result = await loadOwnerHistoricalPreview(tx, {
    actorUserId: input.actorUserId,

    plannedLaunchAt: input.plannedLaunchAt,

    lockMode: "EXCLUSIVE",

    replacementImportId:
      input.replacementImportId,
  });

  if (!result.success) {
    return result;
  }

  const preview = result.data;

  if (preview.programVersion !== input.expectedVersion) {
    return reject(
      "VERSION_CONFLICT",
      "La configuración del programa cambió. Genera una nueva vista previa.",
    );
  }

  if (preview.previewHash !== input.previewHash) {
    return reject(
      "PREVIEW_CHANGED",
      "Las compras o condiciones cambiaron. Genera una nueva vista previa.",
    );
  }

  // A future launch window may still contain
  // purchases that have not occurred.
  //
  // Final approval must use a completed
  // historical calendar window.

  if (input.plannedLaunchAt > now) {
    return reject(
      "HISTORICAL_WINDOW_NOT_CLOSED",
      "El período histórico todavía no ha finalizado. Actualiza la vista previa en la fecha de lanzamiento.",
    );
  }

  const existingImport = await tx.loyaltyHistoricalImport.findFirst({
    where: {
      programId: preview.programId,
      status: "APPROVED",
    },

    select: {
      id: true,
      approvedAt: true,
      plannedLaunchAt: true,
      qualifyingCredits: true,
    },
  });

  const replacement = preview.replacement;

  if (
    replacement &&
    (
      !existingImport ||
      existingImport.id !== replacement.id ||
      existingImport.id !== input.replacementImportId
    )
  ) {
    return reject(
      "INVALID_REPLACEMENT",
      "La importación aprobada cambió. Genera una nueva vista previa.",
    );
  }

  if (!replacement && existingImport) {
    return reject(
      "IMPORT_ALREADY_APPROVED",
      "Ya existe una importación histórica aprobada.",
    );
  }

  const { policy, summary } = preview;

  if (
    policy.lookbackDays !== 30 ||
    policy.claimValidityDays !== 90 ||
    policy.stampsRequired !== 5 ||
    policy.maximumStampsPerDay !== 1 ||
    !policy.protectTechnicianCommissions ||
    !policy.allowRewardAccumulation
  ) {
    return reject(
      "INVALID_IMPORT_POLICY",
      "Las condiciones de la importación no son válidas.",
    );
  }

  if (preview.credits.length !== summary.qualifyingCredits) {
    throw new Error("LOYALTY_HISTORICAL_CREDIT_COUNT_MISMATCH");
  }

  // Only persist approved pending credits.
  // Do not create memberships, stamps,
  // qualifying visits or rewards here.

  // Supersede the previous batch only after
  // all approval validations have succeeded.
  //
  // Every operation belongs to the same transaction.
  // Any subsequent failure must roll back everything.

  let supersededCredits = 0;

  if (replacement && existingImport) {
    const superseded =
      await tx.loyaltyHistoricalCredit.updateMany({
        where: {
          importId: existingImport.id,

          status: {
            in: ["PENDING", "REQUIRES_REVIEW"],
          },

          memberId: null,
          stampId: null,
          qualifyingVisitId: null,
          appliedAt: null,
        },

        data: {
          status: "SUPERSEDED",
          supersededAt: now,
        },
      });

    if (
      superseded.count !==
      existingImport.qualifyingCredits
    ) {
      throw new Error(
        "LOYALTY_HISTORICAL_SUPERSESSION_CREDIT_CONFLICT",
      );
    }

    supersededCredits = superseded.count;

    const previousBatch =
      await tx.loyaltyHistoricalImport.updateMany({
        where: {
          id: existingImport.id,
          programId: preview.programId,
          status: "APPROVED",
          supersededAt: null,
        },

        data: {
          status: "SUPERSEDED",
          supersededAt: now,
          supersededReason: reason,
        },
      });

    if (previousBatch.count !== 1) {
      throw new Error(
        "LOYALTY_HISTORICAL_SUPERSESSION_CONFLICT",
      );
    }
  }

  const batch = await tx.loyaltyHistoricalImport.create({
    data: {
      programId: preview.programId,

      status: "APPROVED",

      plannedLaunchAt: input.plannedLaunchAt,

      windowStart: summary.windowStart,

      windowEnd: summary.windowEnd,

      lookbackDays: policy.lookbackDays,

      claimValidityDays: policy.claimValidityDays,

      claimExpiresAt: new Date(preview.claimExpiresAt),

      programVersion: preview.programVersion,

      minimumQualifyingPurchase: policy.minimumQualifyingPurchase,

      stampsRequired: policy.stampsRequired,

      maximumStampsPerDay: policy.maximumStampsPerDay,

      stampInactivityDays: policy.stampInactivityDays,

      rewardDiscountPercent: policy.rewardDiscountPercent,

      rewardMaximumDiscount: policy.rewardMaximumDiscount,

      rewardMinimumPurchase: policy.rewardMinimumPurchase,

      rewardValidityDays: policy.rewardValidityDays,

      protectTechnicianCommissions: policy.protectTechnicianCommissions,

      allowRewardAccumulation: policy.allowRewardAccumulation,

      customersEvaluated: summary.customersEvaluated,

      salesEvaluated: summary.salesEvaluated,

      qualifyingCredits: summary.qualifyingCredits,

      skippedSales: summary.skippedSales,

      ambiguousSales: summary.ambiguousSales,

      potentialRewards: summary.potentialRewards,

      previewHash: preview.previewHash,

      approvedByUserId: input.actorUserId,

      approvalReason: reason,

      approvedAt: now,

      idempotencyKey: `loyalty-historical-import:${preview.programVersion}:${preview.previewHash}`,
    },
  });

  if (preview.credits.length > 0) {
    const created = await tx.loyaltyHistoricalCredit.createMany({
      data: preview.credits.map((credit) => ({
        importId: batch.id,

        customerId: credit.customerId,

        saleId: credit.saleId,

        status: "PENDING",

        visitDate: credit.visitDate,

        visitedAt: new Date(credit.visitedAt),

        qualifyingAmount: credit.qualifyingAmount,

        minimumQualifyingPurchase: credit.minimumQualifyingPurchase,

        programVersion: credit.programVersion,

        sourceFingerprint: credit.sourceFingerprint,

        idempotencyKey: `loyalty-historical-credit:${batch.id}:${credit.customerId}:${credit.saleId}`,
      })),
    });

    // Never silently ignore duplicate credits.

    if (created.count !== preview.credits.length) {
      throw new Error("LOYALTY_HISTORICAL_CREDIT_CREATION_MISMATCH");
    }
  }

  // Record approval on the program and
  // increment its administrative version.

  const nextVersion = preview.programVersion + 1;

  const updated = await tx.loyaltyProgram.updateMany({
    where: {
      id: preview.programId,

      status: "DRAFT",

      version: preview.programVersion,

      historicalImportedAt: replacement
        ? { not: null }
        : null,
    },

    data: {
      historicalImportedAt: now,

      version: nextVersion,
    },
  });

  if (updated.count !== 1) {
    throw new Error("LOYALTY_HISTORICAL_PROGRAM_UPDATE_CONFLICT");
  }

  const audit = await appendLoyaltyAudit(tx, {
    action: "HISTORICAL_IMPORT",

    actorUserId: input.actorUserId,

    entityType: "LoyaltyHistoricalImport",

    entityId: batch.id,

    description: replacement
      ? "Importación histórica de TEFF Rewards reemplazada."
      : "Importación histórica de TEFF Rewards aprobada.",

    reason,

    previousState: {
      historicalImportedAt:
        replacement?.approvedAt ?? null,

      version: preview.programVersion,

      previousImportId:
        replacement?.id ?? null,

      plannedLaunchAt:
        replacement?.plannedLaunchAt ?? null,

      qualifyingCredits:
        replacement?.qualifyingCredits ?? 0,
    },

    newState: {
      status: "APPROVED",

      historicalImportedAt: now.toISOString(),

      version: nextVersion,

      qualifyingCredits: summary.qualifyingCredits,

      potentialRewards: summary.potentialRewards,
    },

    metadata: {
      operation: replacement
        ? "REAPPROVE"
        : "APPROVE",

      replacedImportId:
        replacement?.id ?? null,

      supersededCredits,

      importId: batch.id,

      windowStart: summary.windowStart,

      windowEnd: summary.windowEnd,

      plannedLaunchAt: preview.plannedLaunchAt,

      claimExpiresAt: preview.claimExpiresAt,

      customersEvaluated: summary.customersEvaluated,

      eligibleCustomers: summary.eligibleCustomers,

      salesEvaluated: summary.salesEvaluated,

      skippedSales: summary.skippedSales,

      requiresReview: summary.requiresReview,

      maximumDiscountExposure: summary.maximumDiscountExposure,

      previewHash: preview.previewHash,

      membershipsCreated: false,

      rewardsIssued: false,

      financialAdjustmentPerformed: false,
    },

    programVersion: nextVersion,

    idempotencyKey: `loyalty-audit:program-version:${nextVersion}`,
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_HISTORICAL_APPROVAL_AUDIT_CONFLICT");
  }

  return {
    success: true as const,

    importId: batch.id,

    programVersion: nextVersion,

    qualifyingCredits: summary.qualifyingCredits,

    eligibleCustomers: summary.eligibleCustomers,

    potentialRewards: summary.potentialRewards,

    claimExpiresAt: preview.claimExpiresAt,

    replacedImportId:
      replacement?.id ?? null,

    supersededCredits,

    message: replacement
      ? "Importación histórica reemplazada correctamente."
      : "Importación histórica aprobada correctamente.",
  };
}
