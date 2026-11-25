import {
  calculateLoyaltyPurchase,
  meetsLoyaltyPurchaseMinimum,
  type LoyaltyPurchaseInput,
} from "./purchase-eligibility";

import {
  getLoyaltyHistoricalWindow,
  isValidLoyaltyCalendarDate,
} from "./dates";

import { validateLoyaltyConfig } from "./validate-config";

import type {
  LoyaltyProgramConfig,
  LoyaltyHistoricalImportSummary,
  LoyaltyResult,
} from "./types";

const MAX_DATABASE_INTEGER = 2_147_483_647;

export type HistoricalSaleCandidate = {
  saleId: number;
  customerId: number | null;
  visitDate: string;
  saleCompleted: boolean;

  // Must come from trusted customer records.
  hasIdentifiableCustomer: boolean;

  attributionAmbiguous: boolean;
  alreadyCredited: boolean;

  purchase: Omit<LoyaltyPurchaseInput, "customerId">;
};

export type HistoricalExistingVisit = {
  customerId: number;
  visitDate: string;
};

export type HistoricalImportInput = {
  program: LoyaltyProgramConfig;
  plannedLaunchAt: Date;
  candidates: readonly HistoricalSaleCandidate[];

  // Existing non-reversed stamps, including
  // previously imported or consumed stamps.
  existingVisits: readonly HistoricalExistingVisit[];
};

export type HistoricalStampCandidate = {
  customerId: number;
  saleId: number;
  visitDate: string;
  qualifyingAmount: number;
  minimumQualifyingPurchase: number;
  programVersion: number;
  source: "HISTORICAL_IMPORT";
  idempotencyKey: string;
};

export type HistoricalSkipReason =
  | "OUTSIDE_HISTORICAL_WINDOW"
  | "INVALID_VISIT_DATE"
  | "INVALID_SALE_ID"
  | "SALE_NOT_COMPLETED"
  | "CUSTOMER_NOT_IDENTIFIED"
  | "AMBIGUOUS_CUSTOMER_ATTRIBUTION"
  | "ALREADY_CREDITED"
  | "DUPLICATE_SALE"
  | "DAILY_STAMP_LIMIT"
  | "NO_ELIGIBLE_ITEMS"
  | "MINIMUM_PURCHASE_NOT_MET"
  | "INVALID_FINANCIAL_AMOUNT";

export type HistoricalSkippedVisit = {
  saleId: number;
  customerId: number | null;
  visitDate: string;
  reason: HistoricalSkipReason;
  requiresOwnerReview: boolean;
};

export type HistoricalCustomerPreview = {
  customerId: number;
  qualifyingVisits: number;
  potentialRewards: number;
  remainingStamps: number;
  totalQualifyingAmount: number;
};

export type HistoricalImportPlan = {
  summary: LoyaltyHistoricalImportSummary;

  stamps: HistoricalStampCandidate[];

  skipped: HistoricalSkippedVisit[];

  customers: HistoricalCustomerPreview[];

  requiresOwnerApproval: true;
};

function isValidId(value: number | null): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= MAX_DATABASE_INTEGER
  );
}

function visitKey(customerId: number, visitDate: string): string {
  return `${customerId}:${visitDate}`;
}

// Build a read-only preview of historical loyalty credits.
// No memberships, stamps or rewards are created here.
export function planLoyaltyHistoricalImport(
  input: HistoricalImportInput,
): LoyaltyResult<HistoricalImportPlan> {
  const { program, plannedLaunchAt, candidates, existingVisits } = input;

  if (!validateLoyaltyConfig(program).valid) {
    return {
      success: false,
      reason: "PROGRAM_NOT_CONFIGURED",
      message: "La configuración del programa no es válida.",
    };
  }

  // Historical import must be prepared before launch.
  if (program.status !== "DRAFT") {
    return {
      success: false,
      reason: "PROGRAM_INACTIVE",
      message:
        "La importación histórica debe prepararse antes de activar el programa.",
    };
  }

  if (program.historicalImportedAt !== null) {
    return {
      success: false,
      reason: "SALE_ALREADY_PROCESSED",
      message: "La importación histórica ya fue completada.",
    };
  }

  let window: ReturnType<typeof getLoyaltyHistoricalWindow>;

  try {
    window = getLoyaltyHistoricalWindow(
      plannedLaunchAt,
      program.historicalLookbackDays,
    );
  } catch {
    return {
      success: false,
      reason: "CUSTOMER_NOT_ELIGIBLE",
      message: "La fecha de lanzamiento no es válida.",
    };
  }

  const stamps: HistoricalStampCandidate[] = [];
  const skipped: HistoricalSkippedVisit[] = [];

  const customersEvaluated = new Set<number>();
  const ambiguousSaleIds = new Set<number>();
  const occupiedVisits = new Set<string>();
  const seenSales = new Set<number>();

  for (const visit of existingVisits) {
    if (
      !isValidId(visit.customerId) ||
      !isValidLoyaltyCalendarDate(visit.visitDate)
    ) {
      return {
        success: false,
        reason: "REQUIRES_OWNER_REVIEW",
        message:
          "Se encontraron créditos históricos existentes con información inválida.",
      };
    }

    occupiedVisits.add(visitKey(visit.customerId, visit.visitDate));
  }

  const saleOccurrences = new Map<number, number>();

  for (const candidate of candidates) {
    saleOccurrences.set(
      candidate.saleId,
      (saleOccurrences.get(candidate.saleId) ?? 0) + 1,
    );
  }

  function skip(
    candidate: HistoricalSaleCandidate,
    reason: HistoricalSkipReason,
    requiresOwnerReview = false,
  ) {
    skipped.push({
      saleId: candidate.saleId,
      customerId: candidate.customerId,
      visitDate: candidate.visitDate,
      reason,
      requiresOwnerReview,
    });
  }

  // Sort chronologically and use the sale ID to
  // deterministically resolve same-day visits.
  const sortedCandidates = [...candidates].sort(
    (first, second) =>
      first.visitDate.localeCompare(second.visitDate) ||
      first.saleId - second.saleId,
  );

  for (const candidate of sortedCandidates) {
    const { saleId, customerId, visitDate } = candidate;

    if (isValidId(customerId)) {
      customersEvaluated.add(customerId);
    }

    if (!isValidId(saleId)) {
      skip(candidate, "INVALID_SALE_ID", true);
      continue;
    }

    // Duplicate input rows are excluded rather
    // than guessing which financial record is correct.
    if ((saleOccurrences.get(saleId) ?? 0) > 1) {
      skip(candidate, "DUPLICATE_SALE", true);
      continue;
    }

    if (!isValidLoyaltyCalendarDate(visitDate)) {
      skip(candidate, "INVALID_VISIT_DATE", true);
      continue;
    }

    if (visitDate < window.windowStart || visitDate >= window.windowEnd) {
      skip(candidate, "OUTSIDE_HISTORICAL_WINDOW");
      continue;
    }

    if (candidate.saleCompleted !== true) {
      skip(candidate, "SALE_NOT_COMPLETED");
      continue;
    }

    if (candidate.attributionAmbiguous !== false) {
      ambiguousSaleIds.add(saleId);

      skip(candidate, "AMBIGUOUS_CUSTOMER_ATTRIBUTION", true);
      continue;
    }

    if (!isValidId(customerId) || candidate.hasIdentifiableCustomer !== true) {
      skip(candidate, "CUSTOMER_NOT_IDENTIFIED");
      continue;
    }

    if (candidate.alreadyCredited || seenSales.has(saleId)) {
      skip(candidate, "ALREADY_CREDITED");
      continue;
    }

    const purchase = calculateLoyaltyPurchase({
      ...candidate.purchase,
      customerId,
    });

    if (!purchase.success) {
      if (purchase.reason === "CUSTOMER_ATTRIBUTION_AMBIGUOUS") {
        ambiguousSaleIds.add(saleId);

        skip(candidate, "AMBIGUOUS_CUSTOMER_ATTRIBUTION", true);
      } else if (purchase.reason === "NO_ELIGIBLE_ITEMS") {
        skip(candidate, "NO_ELIGIBLE_ITEMS");
      } else {
        skip(candidate, "INVALID_FINANCIAL_AMOUNT", true);
      }

      continue;
    }

    // Historical sales must not contain loyalty
    // discounts from a program that has not launched.
    if (purchase.data.allocatedLoyaltyDiscount > 0) {
      skip(candidate, "INVALID_FINANCIAL_AMOUNT", true);
      continue;
    }

    if (
      !meetsLoyaltyPurchaseMinimum(
        purchase.data.finalEligibleAmount,
        program.minimumQualifyingPurchase,
      )
    ) {
      skip(candidate, "MINIMUM_PURCHASE_NOT_MET");
      continue;
    }

    const key = visitKey(customerId, visitDate);

    if (occupiedVisits.has(key)) {
      skip(candidate, "DAILY_STAMP_LIMIT");
      continue;
    }

    occupiedVisits.add(key);
    seenSales.add(saleId);

    stamps.push({
      customerId,
      saleId,
      visitDate,
      qualifyingAmount: purchase.data.finalEligibleAmount,
      minimumQualifyingPurchase: program.minimumQualifyingPurchase,
      programVersion: program.version,
      source: "HISTORICAL_IMPORT",
      idempotencyKey: `loyalty-stamp:historical:${customerId}:${saleId}`,
    });
  }

  const customerTotals = new Map<number, HistoricalCustomerPreview>();

  for (const stamp of stamps) {
    const current = customerTotals.get(stamp.customerId) ?? {
      customerId: stamp.customerId,
      qualifyingVisits: 0,
      potentialRewards: 0,
      remainingStamps: 0,
      totalQualifyingAmount: 0,
    };

    current.qualifyingVisits += 1;

    current.totalQualifyingAmount += stamp.qualifyingAmount;

    current.potentialRewards = Math.floor(
      current.qualifyingVisits / program.stampsRequired,
    );

    current.remainingStamps = current.qualifyingVisits % program.stampsRequired;

    customerTotals.set(stamp.customerId, current);
  }

  const customers = [...customerTotals.values()].sort(
    (first, second) =>
      second.qualifyingVisits - first.qualifyingVisits ||
      first.customerId - second.customerId,
  );

  const potentialRewards = customers.reduce(
    (total, customer) => total + customer.potentialRewards,
    0,
  );

  return {
    success: true,
    data: {
      summary: {
        windowStart: window.windowStart,
        windowEnd: window.windowEnd,
        customersEvaluated: customersEvaluated.size,
        salesEvaluated: candidates.length,
        qualifyingVisits: stamps.length,
        skippedVisits: skipped.length,
        ambiguousSales: ambiguousSaleIds.size,
        potentialRewards,
      },

      stamps,
      skipped,
      customers,
      requiresOwnerApproval: true,
    },
  };
}
