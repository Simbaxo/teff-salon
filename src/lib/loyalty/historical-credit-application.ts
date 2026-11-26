import type { Prisma } from "@/generated/prisma/client";

import type { LoyaltyProgramConfig, LoyaltyMemberRecord } from "./types";

import { evaluateHistoricalClaimEligibility } from "./historical-claim-eligibility";

import { loadHistoricalSaleEvidence } from "./historical-evidence-repository";

import { calculateLoyaltyPurchase } from "./purchase-eligibility";

import { loadLoyaltyStampCreditState } from "./stamp-repository";

import {
  loadLoyaltyQualifyingVisit,
  recordLoyaltyQualifyingVisit,
} from "./qualifying-visit-repository";

import { recalculateLoyaltyMemberActivity } from "./member-activity";

import { issueAvailableLoyaltyMilestones } from "./milestone-issuance";

import { loadLoyaltyReviewRestrictions } from "./review-restrictions";

import { appendLoyaltyAudit } from "./audit-repository";

import { createLoyaltyNotifications } from "./notification-repository";

import { buildLoyaltyNotificationTemplate } from "./notification-templates";

import { runOptionalLoyaltyNotification } from "./notification-safety";

type ApplicationInput = {
  program: LoyaltyProgramConfig;
  member: LoyaltyMemberRecord;
  now: Date;
};

export async function applyHistoricalLoyaltyCredits(
  tx: Prisma.TransactionClient,
  input: ApplicationInput,
) {
  const { program, member, now } = input;

  const result = {
    appliedCredits: 0,
    expiredCredits: 0,
    blockedCredits: 0,
    issuedRewards: 0,
    requiresOwnerReview: false,
    member,
  };

  // The caller must hold the program,
  // customer identity and membership locks.

  if (program.status !== "ACTIVE") {
    return result;
  }

  // Temporary development-only protection.
  // Production application requires additional
  // financial correction safeguards.

  if (
    process.env.NODE_ENV !== "development" &&
    process.env.NODE_ENV !== "test"
  ) {
    return result;
  }

  const databaseUrl = new URL(process.env.DATABASE_URL ?? "");

  if (
    databaseUrl.protocol !== "postgresql:" ||
    databaseUrl.hostname !== "127.0.0.1" ||
    databaseUrl.port !== "5433" ||
    databaseUrl.pathname !== "/teff_rewards_history_test" ||
    databaseUrl.username !== "teff_local"
  ) {
    return result;
  }

  const databases = await tx.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  if (
    databases.length !== 1 ||
    databases[0].database !== "teff_rewards_history_test"
  ) {
    throw new Error("LOYALTY_HISTORICAL_DATABASE_BOUNDARY");
  }

  const batch = await tx.loyaltyHistoricalImport.findFirst({
    where: {
      programId: program.id,
      status: "APPROVED",
    },
  });

  if (!batch) {
    return result;
  }

  const credits = await tx.loyaltyHistoricalCredit.findMany({
    where: {
      importId: batch.id,
      customerId: member.customerId,
      status: "PENDING",
    },

    orderBy: [{ visitedAt: "asc" }, { id: "asc" }],
  });

  if (credits.length === 0) {
    return result;
  }

  // Verify current customer identity against
  // the verified membership.

  const customer = await tx.customer.findUnique({
    where: {
      id: member.customerId,
    },

    select: {
      id: true,
      phone: true,
    },
  });

  if (!customer || !customer.phone || customer.phone !== member.verifiedPhone) {
    return {
      ...result,
      requiresOwnerReview: true,
    };
  }

  const restrictions = await loadLoyaltyReviewRestrictions(tx, {
    memberId: member.id,
  });

  if (restrictions.blockStampAccumulation) {
    return {
      ...result,
      requiresOwnerReview: true,
    };
  }

  async function blockCredit(creditId: number, reason: string) {
    const updated = await tx.loyaltyHistoricalCredit.updateMany({
      where: {
        id: creditId,
        importId: batch!.id,
        customerId: member.customerId,
        status: "PENDING",
      },

      data: {
        status: "REQUIRES_REVIEW",
        reviewRequiredAt: now,
        reviewReason: reason,
      },
    });

    if (updated.count !== 1) {
      throw new Error("LOYALTY_HISTORICAL_REVIEW_CONFLICT");
    }

    const audit = await appendLoyaltyAudit(tx, {
      memberId: member.id,

      action: "REVIEW_REQUIRED",

      entityType: "LoyaltyHistoricalCredit",
      entityId: creditId,

      description: "Crédito histórico requiere revisión administrativa.",

      reason,

      previousState: {
        status: "PENDING",
      },

      newState: {
        status: "REQUIRES_REVIEW",
      },

      programVersion: program.version,

      idempotencyKey: `loyalty-audit:historical-credit-review:${creditId}`,
    });

    if (audit.duplicate) {
      throw new Error("LOYALTY_HISTORICAL_REVIEW_AUDIT_CONFLICT");
    }

    result.blockedCredits += 1;
    result.requiresOwnerReview = true;
  }

  async function expireCredit(creditId: number) {
    const updated = await tx.loyaltyHistoricalCredit.updateMany({
      where: {
        id: creditId,
        importId: batch!.id,
        customerId: member.customerId,
        status: "PENDING",
      },

      data: {
        status: "EXPIRED",
        expiredAt: now,
      },
    });

    if (updated.count !== 1) {
      throw new Error("LOYALTY_HISTORICAL_EXPIRATION_CONFLICT");
    }

    const audit = await appendLoyaltyAudit(tx, {
      memberId: member.id,

      action: "HISTORICAL_IMPORT",

      entityType: "LoyaltyHistoricalCredit",
      entityId: creditId,

      description: "Crédito histórico vencido por plazo de inscripción.",

      previousState: {
        status: "PENDING",
      },

      newState: {
        status: "EXPIRED",
        expiredAt: now.toISOString(),
      },

      metadata: {
        operation: "EXPIRE",
      },

      programVersion: program.version,

      idempotencyKey: `loyalty-audit:historical-credit-expired:${creditId}`,
    });

    if (audit.duplicate) {
      throw new Error("LOYALTY_HISTORICAL_EXPIRATION_AUDIT_CONFLICT");
    }

    result.expiredCredits += 1;
  }

  // Validate approved policy and claim dates
  // before retrieving financial evidence.

  const eligibleCredits: typeof credits = [];

  for (const credit of credits) {
    const eligibility = evaluateHistoricalClaimEligibility({
      program,
      member,
      batch,
      credit,
      now,
    });

    if (!eligibility.eligible) {
      if (eligibility.reason === "HISTORICAL_CLAIM_EXPIRED") {
        await expireCredit(credit.id);
      } else if (eligibility.requiresOwnerReview) {
        await blockCredit(credit.id, eligibility.reason);
      }

      continue;
    }

    eligibleCredits.push(credit);
  }

  if (eligibleCredits.length === 0) {
    return result;
  }

  // Retrieve only the customer's approved sales.
  // Never regenerate the entire import.

  const evidence = await loadHistoricalSaleEvidence(tx, {
    plannedLaunchAt: batch.plannedLaunchAt,

    lookbackDays: batch.lookbackDays,

    saleIds: eligibleCredits.map((credit) => credit.saleId),
  });

  const acceptedSales = new Map(
    evidence.accepted.map((entry) => [entry.candidate.saleId, entry]),
  );

  for (const credit of eligibleCredits) {
    const source = acceptedSales.get(credit.saleId);

    if (!source) {
      await blockCredit(credit.id, "HISTORICAL_PURCHASE_NO_LONGER_ELIGIBLE");

      continue;
    }

    if (
      source.candidate.customerId !== member.customerId ||
      source.candidate.visitDate !== credit.visitDate ||
      source.visitedAt.getTime() !== credit.visitedAt.getTime() ||
      source.sourceFingerprint !== credit.sourceFingerprint
    ) {
      await blockCredit(credit.id, "HISTORICAL_PURCHASE_EVIDENCE_CHANGED");

      continue;
    }

    const purchase = calculateLoyaltyPurchase({
      ...source.candidate.purchase,

      customerId: member.customerId,
    });

    if (
      !purchase.success ||
      purchase.data.finalEligibleAmount !== credit.qualifyingAmount
    ) {
      await blockCredit(credit.id, "HISTORICAL_FINANCIAL_AMOUNT_CHANGED");

      continue;
    }

    const existingVisit = await loadLoyaltyQualifyingVisit(
      tx,
      member.id,
      credit.saleId,
    );

    const creditState = await loadLoyaltyStampCreditState(tx, {
      memberId: member.id,
      saleId: credit.saleId,
      visitDate: credit.visitDate,
    });

    if (
      existingVisit ||
      creditState.alreadyCreditedSale ||
      creditState.alreadyEarnedStampForDay
    ) {
      await blockCredit(credit.id, "HISTORICAL_DUPLICATE_ACTIVITY");

      continue;
    }

    // Create the historical stamp without
    // modifying the regular checkout engine.

    const stamp = await tx.loyaltyStamp.create({
      data: {
        memberId: member.id,
        saleId: credit.saleId,

        status: "AVAILABLE",
        source: "HISTORICAL_IMPORT",

        visitDate: credit.visitDate,

        qualifyingAmount: credit.qualifyingAmount,

        minimumQualifyingPurchase: credit.minimumQualifyingPurchase,

        programVersion: credit.programVersion,

        earnedAt: credit.visitedAt,
        issuedAt: now,

        idempotencyKey: `loyalty-stamp:historical:${member.customerId}:${credit.saleId}`,
      },
    });

    const stampAudit = await appendLoyaltyAudit(tx, {
      memberId: member.id,

      action: "STAMP_EARNED",

      entityType: "LoyaltyStamp",
      entityId: stamp.id,

      description: "Sello acumulado por compra histórica aprobada.",

      newState: {
        status: "AVAILABLE",

        qualifyingAmount: credit.qualifyingAmount,

        visitDate: credit.visitDate,
      },

      metadata: {
        source: "HISTORICAL_IMPORT",
        saleId: credit.saleId,
        historicalCreditId: credit.id,
        importId: batch.id,
      },

      programVersion: credit.programVersion,

      idempotencyKey: `loyalty-audit:stamp-earned:${member.id}:${credit.saleId}`,
    });

    if (stampAudit.duplicate) {
      throw new Error("LOYALTY_HISTORICAL_STAMP_AUDIT_CONFLICT");
    }

    const visit = await recordLoyaltyQualifyingVisit(tx, {
      memberId: member.id,
      saleId: credit.saleId,

      source: "HISTORICAL_IMPORT",

      qualifyingAmount: credit.qualifyingAmount,

      minimumQualifyingPurchase: credit.minimumQualifyingPurchase,

      programVersion: credit.programVersion,

      visitedAt: credit.visitedAt,
      qualifiedAt: now,

      stampAwarded: true,
    });

    if (visit.duplicate) {
      throw new Error("LOYALTY_HISTORICAL_VISIT_CONFLICT");
    }

    // Associate the approved credit with
    // its newly persisted loyalty activity.

    const updated = await tx.loyaltyHistoricalCredit.updateMany({
      where: {
        id: credit.id,
        importId: batch.id,
        customerId: member.customerId,
        status: "PENDING",

        memberId: null,
        stampId: null,
        qualifyingVisitId: null,
        appliedAt: null,
      },

      data: {
        status: "APPLIED",

        memberId: member.id,
        stampId: stamp.id,

        qualifyingVisitId: visit.record.id,

        appliedAt: now,
      },
    });

    if (updated.count !== 1) {
      throw new Error("LOYALTY_HISTORICAL_APPLICATION_CONFLICT");
    }

    const applicationAudit = await appendLoyaltyAudit(tx, {
      memberId: member.id,

      action: "HISTORICAL_IMPORT",

      entityType: "LoyaltyHistoricalCredit",
      entityId: credit.id,

      description: "Crédito histórico aplicado a la membresía.",

      previousState: {
        status: "PENDING",
      },

      newState: {
        status: "APPLIED",
        stampId: stamp.id,
        appliedAt: now.toISOString(),
      },

      metadata: {
        operation: "APPLY",
        importId: batch.id,
        saleId: credit.saleId,
        qualifyingVisitId: visit.record.id,
      },

      programVersion: program.version,

      idempotencyKey: `loyalty-audit:historical-credit-applied:${credit.id}`,
    });

    if (applicationAudit.duplicate) {
      throw new Error("LOYALTY_HISTORICAL_APPLICATION_AUDIT_CONFLICT");
    }

    result.appliedCredits += 1;
  }

  if (result.appliedCredits === 0) {
    return result;
  }

  // Recalculate membership activity using
  // the authoritative qualifying visit ledger.

  const activity = await recalculateLoyaltyMemberActivity(tx, {
    memberId: member.id,
    now,
  });

  result.member = activity.member;

  // Issue rewards only after all historical
  // stamps and qualifying visits are persisted.

  if (!result.requiresOwnerReview) {
    const milestones = await issueAvailableLoyaltyMilestones(tx, {
      program,
      member: activity.member,
      now,
    });

    result.issuedRewards = milestones.issuedRewardCount;

    // Notify newly unlocked historical rewards.
    //
    // Do not generate individual notifications
    // for imported historical stamps.

    for (const { reward } of milestones.rewards) {
      await runOptionalLoyaltyNotification(tx, () =>
        createLoyaltyNotifications(tx, {
          program,
          member: activity.member,

          template: buildLoyaltyNotificationTemplate({
            type: "REWARD_UNLOCKED",

            reward: {
              discountPercent: reward.discountPercent,
              maximumDiscount: reward.maximumDiscount,
              minimumPurchase: reward.minimumPurchase,
              expiresAt: reward.expiresAt,
            },
          }),

          rewardId: reward.id,

          eventKey: `reward:${reward.id}`,

          now,
        }),
      );
    }

    if (milestones.reason === "REQUIRES_OWNER_REVIEW") {
      result.requiresOwnerReview = true;
    }
  }

  return result;
}
