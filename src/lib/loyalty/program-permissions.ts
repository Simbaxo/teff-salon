import type {
  LoyaltyOperation,
  LoyaltyProgramConfig,
  LoyaltyResult,
} from "./types";

export type LoyaltyProgramStatus = LoyaltyProgramConfig["status"];

type OperationPermission = LoyaltyResult<{
  operation: LoyaltyOperation;
}>;

const activeOperations: ReadonlySet<LoyaltyOperation> = new Set([
  "ENROLL",
  "EARN_STAMP",
  "ISSUE_REWARD",
  "REDEEM_REWARD",
  "ISSUE_WELCOME_REWARD",
  "VIEW_CARD",
  "SEND_NOTIFICATION",
  "MANUAL_ADJUSTMENT",
  "REVERSE_TRANSACTION",
]);

const pausedOperations: ReadonlySet<LoyaltyOperation> = new Set([
  "REDEEM_REWARD",
  "VIEW_CARD",
  "MANUAL_ADJUSTMENT",
  "REVERSE_TRANSACTION",
]);

const draftOperations: ReadonlySet<LoyaltyOperation> = new Set([
  "MANUAL_ADJUSTMENT",
  "REVERSE_TRANSACTION",
]);

// Evaluate program-level operation permissions.
// This does not replace staff or customer authorization.
export function evaluateLoyaltyOperation(
  status: LoyaltyProgramStatus | null | undefined,
  operation: LoyaltyOperation,
): OperationPermission {
  if (status == null) {
    return {
      success: false,
      reason: "PROGRAM_NOT_CONFIGURED",
      message: "El programa TEFF Rewards todavía no está configurado.",
    };
  }

  let allowed = false;

  switch (status) {
    case "ACTIVE":
      allowed = activeOperations.has(operation);
      break;

    case "PAUSED":
      allowed = pausedOperations.has(operation);
      break;

    case "DRAFT":
      allowed = draftOperations.has(operation);
      break;

    default:
      return {
        success: false,
        reason: "PROGRAM_INACTIVE",
        message: "El estado del programa no es válido.",
      };
  }

  if (allowed) {
    return {
      success: true,
      data: { operation },
    };
  }

  if (status === "PAUSED") {
    return {
      success: false,
      reason: "PROGRAM_PAUSED",
      message:
        "Esta operación no está disponible mientras TEFF Rewards está pausado.",
    };
  }

  return {
    success: false,
    reason: "PROGRAM_INACTIVE",
    message: "Esta operación no está disponible actualmente.",
  };
}

// Convenience helper for checking program availability.
export function canPerformLoyaltyOperation(
  status: LoyaltyProgramStatus | null | undefined,
  operation: LoyaltyOperation,
): boolean {
  return evaluateLoyaltyOperation(status, operation).success;
}
