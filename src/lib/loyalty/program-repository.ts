import type { Prisma } from "@/generated/prisma/client";

import { LOYALTY_PROGRAM_ID } from "./constants";

import {
  lockLoyaltyProgramForOperation,
  lockLoyaltyProgramForUpdate,
} from "./locks";

import { validateLoyaltyConfig } from "./validate-config";

import type { LoyaltyProgramConfig, LoyaltyResult } from "./types";

export type LoyaltyProgramLockMode = "SHARED" | "EXCLUSIVE";

// Load and validate the singleton program configuration.
//
// The caller must supply an existing transaction client.
// Never create another database connection here.
//
// Acquire the program lock before membership locks.
export async function loadLoyaltyProgram(
  tx: Prisma.TransactionClient,
  lockMode: LoyaltyProgramLockMode = "SHARED",
): Promise<LoyaltyResult<LoyaltyProgramConfig>> {
  switch (lockMode) {
    case "SHARED":
      await lockLoyaltyProgramForOperation(tx);
      break;

    case "EXCLUSIVE":
      await lockLoyaltyProgramForUpdate(tx);
      break;

    default:
      throw new Error("LOYALTY_INVALID_PROGRAM_LOCK_MODE");
  }

  const program = await tx.loyaltyProgram.findUnique({
    where: {
      id: LOYALTY_PROGRAM_ID,
    },
  });

  // Missing configuration must never implicitly
  // activate or initialize the loyalty program.
  if (!program) {
    return {
      success: false,
      reason: "PROGRAM_NOT_CONFIGURED",
      message: "El programa TEFF Rewards no está configurado.",
    };
  }

  const validation = validateLoyaltyConfig(program);

  if (!validation.valid) {
    return {
      success: false,
      reason: "PROGRAM_NOT_CONFIGURED",
      message: "La configuración de TEFF Rewards no es válida.",
    };
  }

  return {
    success: true,
    data: program,
  };
}
