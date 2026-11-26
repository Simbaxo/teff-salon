import "server-only";

import type { Prisma } from "@/generated/prisma/client";

import {
  auditActionLabels,
  auditCategoryActions,
  type AuditCategory,
} from "./owner-audit-labels";

import type { RewardsReportingRange } from "./owner-reporting-period";

const PAGE_SIZE = 25;

type AuditValue = string | number | boolean | null;

type SafeAuditSnapshot = Record<string, AuditValue>;

// Only expose explicitly approved audit fields.
// Never forward unrestricted JSON metadata.

const allowedSnapshotFields = new Set([
  "status",
  "type",
  "version",
  "programVersion",

  "minimumQualifyingPurchase",
  "stampsRequired",
  "maximumStampsPerDay",
  "stampInactivityDays",

  "welcomeDiscountEnabled",
  "welcomeDiscountPercent",
  "welcomeMaximumDiscount",
  "welcomeMinimumPurchase",
  "welcomeValidityDays",

  "rewardDiscountPercent",
  "rewardMaximumDiscount",
  "rewardMinimumPurchase",
  "rewardValidityDays",

  "maximumRedemptionsPerDay",
  "protectTechnicianCommissions",
  "allowDiscountStacking",
  "earnStampsOnRedemption",
  "allowRewardAccumulation",

  "historicalLookbackDays",
  "historicalImportedAt",

  "digitalNotificationsEnabled",
  "whatsappNotificationsEnabled",
  "whatsappConsent",

  "launchedAt",
  "pausedAt",
  "enrolledAt",
  "earnedAt",
  "issuedAt",
  "expiresAt",
  "consumedAt",
  "redeemedAt",
  "expiredAt",
  "reversedAt",
  "resolvedAt",

  "lastQualifyingVisitAt",

  "discountPercent",
  "maximumDiscount",
  "minimumPurchase",
  "requiredStamps",
  "validityDays",

  "eligibleSubtotal",
  "discountAmount",
  "finalEligibleAmount",
  "protectedCommissionBaseAmount",

  "qualifyingAmount",
  "correctedEligibleAmount",
  "fullyRefunded",

  "visitDate",
  "redemptionDate",
  "stampAwarded",

  "memberId",
  "customerId",
  "saleId",
  "stampId",
  "rewardId",
  "redemptionId",
  "resolvedByUserId",

  "operation",
  "initialActivation",
  "changedFieldCount",
  "originalProgramVersion",
  "existingRewardsModified",
  "expirationDatesExtended",

  "financialAdjustmentPerformed",
  "rewardAdjustmentPerformed",

  "termsVersion",
  "privacyPolicyVersion",

  "importId",
  "previousImportId",
  "replacedImportId",
  "historicalCreditId",
  "qualifyingVisitId",
  "plannedLaunchAt",
  "claimExpiresAt",
  "windowStart",
  "windowEnd",
  "qualifyingCredits",
  "potentialRewards",
  "customersEvaluated",
  "eligibleCustomers",
  "salesEvaluated",
  "skippedSales",
  "requiresReview",
  "supersededCredits",
  "maximumDiscountExposure",
  "membershipsCreated",
  "rewardsIssued",
  "appliedAt",
]);

function sanitizeSnapshot(value: Prisma.JsonValue | null): SafeAuditSnapshot {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const entries: [string, AuditValue][] = [];

  for (const [key, item] of Object.entries(value)) {
    if (!allowedSnapshotFields.has(key)) {
      continue;
    }

    if (item === null || typeof item === "boolean") {
      entries.push([key, item]);
      continue;
    }

    if (typeof item === "number" && Number.isSafeInteger(item)) {
      entries.push([key, item]);
      continue;
    }

    if (typeof item === "string" && item.length <= 500) {
      entries.push([key, item]);
    }
  }

  return Object.fromEntries(entries);
}

function parseSearchId(query: string): number | null {
  const normalized = query.replace(/^#/, "");

  if (!/^\d+$/.test(normalized)) {
    return null;
  }

  const id = Number(normalized);

  return Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
}

export async function loadOwnerAuditDirectory(
  tx: Prisma.TransactionClient,

  input: {
    category: AuditCategory;
    query: string;
    page: number;
    range: RewardsReportingRange;
  },
) {
  const { category, query, page, range } = input;

  const now = new Date();

  const conditions: Prisma.LoyaltyAuditLogWhereInput[] = [];

  if (category !== "all") {
    conditions.push({
      action: {
        in: auditCategoryActions[category],
      },
    });
  }

  if (query) {
    const id = parseSearchId(query);

    const search: Prisma.LoyaltyAuditLogWhereInput[] = [];

    if (id !== null) {
      search.push({ id }, { entityId: id });
    }

    if (query.length >= 2) {
      search.push(
        {
          description: {
            contains: query,
            mode: "insensitive",
          },
        },

        {
          member: {
            is: {
              customer: {
                is: {
                  name: {
                    contains: query,
                    mode: "insensitive",
                  },
                },
              },
            },
          },
        },

        {
          actor: {
            is: {
              name: {
                contains: query,
                mode: "insensitive",
              },
            },
          },
        },
      );
    }

    if (search.length === 0) {
      return {
        events: [],
        hasNextPage: false,
      };
    }

    conditions.push({
      OR: search,
    });
  }

  const events = await tx.loyaltyAuditLog.findMany({
    where: {
      programId: 1,

      createdAt: {
        gte: range.start,
        lt: range.endExclusive,
        lte: now,
      },

      AND: conditions,
    },

    select: {
      id: true,
      action: true,

      entityType: true,
      entityId: true,

      description: true,
      reason: true,

      previousState: true,
      newState: true,
      metadata: true,

      programVersion: true,
      createdAt: true,

      actor: {
        select: {
          id: true,
          name: true,
        },
      },

      member: {
        select: {
          id: true,

          customer: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
    },

    orderBy: [{ createdAt: "desc" }, { id: "desc" }],

    skip: (page - 1) * PAGE_SIZE,

    take: PAGE_SIZE + 1,
  });

  return {
    events: events.slice(0, PAGE_SIZE).map((event) => {
      const previousState = sanitizeSnapshot(event.previousState);

      const newState = sanitizeSnapshot(event.newState);

      const metadata = sanitizeSnapshot(event.metadata);

      const resumed =
        event.action === "PROGRAM_ACTIVATED" && metadata.operation === "RESUME";

      const keys = new Set([
        ...Object.keys(previousState),
        ...Object.keys(newState),
      ]);

      const changes = [...keys]
        .filter((key) => previousState[key] !== newState[key])
        .map((key) => ({
          field: key,

          previous: previousState[key] ?? null,

          next: newState[key] ?? null,
        }));

      return {
        id: event.id,

        action: event.action,

        title: resumed ? "Programa reanudado" : auditActionLabels[event.action],

        description: event.description,
        reason: event.reason,

        entityType: event.entityType,
        entityId: event.entityId,

        programVersion: event.programVersion,
        createdAt: event.createdAt,

        actor: event.actor,
        member: event.member,

        changes,
        metadata,
      };
    }),

    hasNextPage: events.length > PAGE_SIZE,
  };
}

export type OwnerAuditDirectory = Awaited<
  ReturnType<typeof loadOwnerAuditDirectory>
>;

export type OwnerAuditEvent = OwnerAuditDirectory["events"][number];
