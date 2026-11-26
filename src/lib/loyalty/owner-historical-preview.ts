import "server-only";

import { createHash } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";

import { loadLoyaltyProgram } from "./program-repository";

import { loadHistoricalSaleEvidence } from "./historical-evidence-repository";

import { planLoyaltyHistoricalImport } from "./historical-import";

import { addLoyaltyValidityDays } from "./dates";

const CLAIM_VALIDITY_DAYS = 90;

function reject(code: string, message: string) {
  return {
    success: false as const,
    code,
    message,
  };
}

export async function loadOwnerHistoricalPreview(
  tx: Prisma.TransactionClient,

  input: {
    actorUserId: number;
    plannedLaunchAt: Date;
    lockMode?: "SHARED" | "EXCLUSIVE";

    replacementImportId?: number;
  },
) {
  const { actorUserId, plannedLaunchAt } = input;

  if (
    !Number.isSafeInteger(actorUserId) ||
    actorUserId <= 0 ||
    actorUserId > 2_147_483_647
  ) {
    return reject("NOT_AUTHORIZED", "Acceso denegado.");
  }

  const actor = await tx.user.findUnique({
    where: {
      id: actorUserId,
    },

    select: {
      id: true,
      active: true,
      role: true,
    },
  });

  if (!actor || !actor.active || actor.role !== "OWNER") {
    return reject(
      "NOT_AUTHORIZED",
      "No tienes autorización para consultar la importación.",
    );
  }

  if (
    !(plannedLaunchAt instanceof Date) ||
    !Number.isFinite(plannedLaunchAt.getTime())
  ) {
    return reject(
      "INVALID_LAUNCH_DATE",
      "La fecha de lanzamiento no es válida.",
    );
  }

  const configuration = await loadLoyaltyProgram(
    tx,
    input.lockMode ?? "SHARED",
  );

  if (!configuration.success) {
    return reject("PROGRAM_NOT_CONFIGURED", configuration.message);
  }

  const program = configuration.data;

  // Historical import is only prepared
  // before the official program launch.

  if (program.status !== "DRAFT") {
    return reject(
      "PROGRAM_NOT_DRAFT",
      "La importación histórica debe prepararse antes de activar TEFF Rewards.",
    );
  }

  const existingImport =
    await tx.loyaltyHistoricalImport.findFirst({
      where: {
        programId: program.id,
        status: "APPROVED",
      },

      select: {
        id: true,
        approvedAt: true,
        plannedLaunchAt: true,
        qualifyingCredits: true,
      },
    });

  let replacement: {
    id: number;
    plannedLaunchAt: string;
    approvedAt: string;
    qualifyingCredits: number;
  } | null = null;

  if (input.replacementImportId !== undefined) {
    if (
      !Number.isSafeInteger(input.replacementImportId) ||
      input.replacementImportId <= 0 ||
      !existingImport ||
      existingImport.id !== input.replacementImportId ||
      program.historicalImportedAt === null ||
      program.launchedAt !== null
    ) {
      return reject(
        "INVALID_REPLACEMENT",
        "La importación seleccionada no puede reemplazarse.",
      );
    }

    const creditCounts =
      await tx.loyaltyHistoricalCredit.groupBy({
        by: ["status"],

        where: {
          importId: existingImport.id,
        },

        _count: {
          _all: true,
        },
      });

    const totalCredits = creditCounts.reduce(
      (total, entry) => total + entry._count._all,
      0,
    );

    if (totalCredits !== existingImport.qualifyingCredits) {
      return reject(
        "IMPORT_INCONSISTENT",
        "Los créditos registrados requieren revisión administrativa.",
      );
    }

    if (
      creditCounts.some(
        (entry) =>
          entry.status !== "PENDING" &&
          entry.status !== "REQUIRES_REVIEW",
      )
    ) {
      return reject(
        "IMPORT_REPLACEMENT_BLOCKED",
        "La importación contiene créditos que no pueden reemplazarse.",
      );
    }

    replacement = {
      id: existingImport.id,
      plannedLaunchAt:
        existingImport.plannedLaunchAt.toISOString(),
      approvedAt:
        existingImport.approvedAt.toISOString(),
      qualifyingCredits:
        existingImport.qualifyingCredits,
    };
  } else if (
    existingImport ||
    program.historicalImportedAt !== null
  ) {
    return reject(
      "IMPORT_ALREADY_COMPLETED",
      "Ya existe una importación histórica registrada.",
    );
  }

  const evidence = await loadHistoricalSaleEvidence(tx, {
    plannedLaunchAt,

    lookbackDays: program.historicalLookbackDays,
  });

  const plan = planLoyaltyHistoricalImport({
    // A replacement preview does not reset
    // the persisted import timestamp.
    //
    // Only the in-memory planning configuration
    // is adjusted after validating replacement eligibility.

    program: replacement
      ? {
          ...program,
          historicalImportedAt: null,
        }
      : program,

    plannedLaunchAt,

    candidates: evidence.accepted.map((entry) => entry.candidate),

    existingVisits: evidence.existingVisits,
  });

  if (!plan.success) {
    return reject(plan.reason, plan.message);
  }

  const evidenceBySaleId = new Map(
    evidence.accepted.map((entry) => [entry.candidate.saleId, entry]),
  );

  const customerNames = new Map<number, string>();

  for (const entry of evidence.accepted) {
    const customerId = entry.candidate.customerId;

    if (customerId !== null) {
      customerNames.set(customerId, entry.customerName);
    }
  }

  // Attach persisted financial evidence to
  // every proposed historical credit.

  const credits = plan.data.stamps.map((stamp) => {
    const source = evidenceBySaleId.get(stamp.saleId);

    if (!source) {
      throw new Error("LOYALTY_HISTORICAL_EVIDENCE_MISSING");
    }

    return {
      ...stamp,

      visitedAt: source.visitedAt.toISOString(),

      sourceFingerprint: source.sourceFingerprint,
    };
  });

  // Combine financial evidence exclusions
  // with eligibility planner exclusions.

  const skipped = [
    ...evidence.rejected.map((entry) => ({
      saleId: entry.saleId,

      reason: entry.reason,

      requiresOwnerReview: entry.requiresOwnerReview,
    })),

    ...plan.data.skipped.map((entry) => ({
      saleId: entry.saleId,

      reason: entry.reason,

      requiresOwnerReview: entry.requiresOwnerReview,
    })),
  ].sort((a, b) => a.saleId - b.saleId || a.reason.localeCompare(b.reason));

  const customers = plan.data.customers.map((customer) => ({
    ...customer,

    customerName:
      customerNames.get(customer.customerId) ??
      `Cliente #${customer.customerId}`,
  }));

  const potentialRewards = plan.data.summary.potentialRewards;

  const maximumDiscountExposure =
    potentialRewards * program.rewardMaximumDiscount;

  if (!Number.isSafeInteger(maximumDiscountExposure)) {
    throw new Error("LOYALTY_HISTORICAL_EXPOSURE_OVERFLOW");
  }

  const claimExpiresAt = addLoyaltyValidityDays(
    plannedLaunchAt,
    CLAIM_VALIDITY_DAYS,
  );

  const ambiguousSales = skipped.filter(
    (entry) => entry.reason === "AMBIGUOUS_CUSTOMER_ATTRIBUTION",
  ).length;

  const requiresReview = skipped.filter(
    (entry) => entry.requiresOwnerReview,
  ).length;

  const summary = {
    windowStart: evidence.window.windowStart,

    windowEnd: evidence.window.windowEnd,

    salesEvaluated: evidence.salesEvaluated,

    customersEvaluated: plan.data.summary.customersEvaluated,

    eligibleCustomers: customers.length,

    qualifyingCredits: credits.length,

    skippedSales: skipped.length,

    ambiguousSales,

    requiresReview,

    potentialRewards,

    maximumDiscountExposure,
  };

  if (
    summary.salesEvaluated !==
    summary.qualifyingCredits + summary.skippedSales
  ) {
    throw new Error("LOYALTY_HISTORICAL_SUMMARY_MISMATCH");
  }

  // Preserve the financial and eligibility
  // policies reviewed by the OWNER.

  const policy = {
    programVersion: program.version,

    lookbackDays: program.historicalLookbackDays,

    claimValidityDays: CLAIM_VALIDITY_DAYS,

    minimumQualifyingPurchase: program.minimumQualifyingPurchase,

    stampsRequired: program.stampsRequired,

    maximumStampsPerDay: program.maximumStampsPerDay,

    stampInactivityDays: program.stampInactivityDays,

    rewardDiscountPercent: program.rewardDiscountPercent,

    rewardMaximumDiscount: program.rewardMaximumDiscount,

    rewardMinimumPurchase: program.rewardMinimumPurchase,

    rewardValidityDays: program.rewardValidityDays,

    protectTechnicianCommissions: program.protectTechnicianCommissions,

    allowRewardAccumulation: program.allowRewardAccumulation,
  };

  // Names and presentation data are excluded
  // from the approval fingerprint.

  const approvalEvidence = {
    schemaVersion: 2,

    programId: program.id,

    replacement,

    plannedLaunchAt: plannedLaunchAt.toISOString(),

    claimExpiresAt: claimExpiresAt.toISOString(),

    policy,

    summary,

    credits: [...credits].sort(
      (a, b) =>
        a.customerId - b.customerId ||
        a.visitDate.localeCompare(b.visitDate) ||
        a.saleId - b.saleId,
    ),

    skipped,
  };

  const previewHash = createHash("sha256")
    .update(JSON.stringify(approvalEvidence))
    .digest("hex");

  return {
    success: true as const,

    data: {
      programId: program.id,

      programVersion: program.version,

      plannedLaunchAt: plannedLaunchAt.toISOString(),

      claimExpiresAt: claimExpiresAt.toISOString(),

      policy,

      summary,

      customers,

      credits,

      skipped,

      previewHash,

      replacement,

      requiresOwnerApproval: true as const,
    },
  };
}

export type OwnerHistoricalPreview = Extract<
  Awaited<ReturnType<typeof loadOwnerHistoricalPreview>>,
  { success: true }
>["data"];
