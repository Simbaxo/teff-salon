import type { Prisma } from "@/generated/prisma/client";

import { loadLoyaltyProgram } from "./program-repository";

import type { LoyaltyReminderCandidate } from "./notification-reminder-candidates";

import { verifyLoyaltyReminderEligibility } from "./notification-reminder-eligibility";

import { createLoyaltyNotifications } from "./notification-repository";

import { runOptionalLoyaltyNotification } from "./notification-safety";

type ProcessReminderInput = {
  candidate: LoyaltyReminderCandidate;
  now: Date;
};

export type ProcessReminderResult = {
  status: "CREATED" | "DUPLICATE" | "SKIPPED" | "FAILED";

  reason: string | null;

  createdCount: number;
  duplicateCount: number;

  digitalCardCount: number;
  whatsappCount: number;
};

function emptyResult(
  status: ProcessReminderResult["status"],
  reason: string,
): ProcessReminderResult {
  return {
    status,
    reason,

    createdCount: 0,
    duplicateCount: 0,

    digitalCardCount: 0,
    whatsappCount: 0,
  };
}

// Process one expiration reminder candidate.
//
// The caller must provide an independent
// protected database transaction.
//
// Never send external messages from this service.

export async function processLoyaltyReminderCandidate(
  tx: Prisma.TransactionClient,
  input: ProcessReminderInput,
): Promise<ProcessReminderResult> {
  const { candidate, now } = input;

  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error("LOYALTY_INVALID_REMINDER_TIMESTAMP");
  }

  // Reload current program settings and acquire
  // the shared program lock before membership locks.

  const configuration = await loadLoyaltyProgram(tx, "SHARED");

  if (!configuration.success) {
    return emptyResult("SKIPPED", "PROGRAM_UNAVAILABLE");
  }

  const program = configuration.data;

  if (program.status !== "ACTIVE") {
    return emptyResult("SKIPPED", "PROGRAM_INACTIVE");
  }

  // Revalidate current membership identity,
  // benefit eligibility and reminder timing.

  const eligibility = await verifyLoyaltyReminderEligibility(tx, {
    program,
    candidate,
    now,
  });

  if (!eligibility.eligible) {
    return emptyResult("SKIPPED", eligibility.reason);
  }

  const { member, template, eventKey, rewardId } = eligibility.data;

  // Persist eligible notifications using
  // deterministic event identifiers.

  const operation = await runOptionalLoyaltyNotification(tx, () =>
    createLoyaltyNotifications(tx, {
      program,
      member,

      template,
      eventKey,
      rewardId,

      scheduledFor: now,
      now,
    }),
  );

  if (!operation.success) {
    return emptyResult("FAILED", "NOTIFICATION_CREATION_FAILED");
  }

  const counts = operation.data;

  if (counts.createdCount > 0) {
    return {
      status: "CREATED",
      reason: null,

      ...counts,
    };
  }

  if (counts.duplicateCount > 0) {
    return {
      status: "DUPLICATE",
      reason: "REMINDER_ALREADY_REGISTERED",

      ...counts,
    };
  }

  return emptyResult("SKIPPED", "NO_ELIGIBLE_CHANNELS");
}
