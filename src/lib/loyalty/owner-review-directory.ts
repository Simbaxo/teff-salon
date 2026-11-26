import "server-only";

import type {
  Prisma,
  LoyaltyReviewCaseStatus,
} from "@/generated/prisma/client";

export type OwnerReviewFilter = "pending" | "resolved" | "dismissed" | "all";

const PAGE_SIZE = 20;

export function resolveReviewFilter(value: unknown): OwnerReviewFilter {
  if (value === "resolved" || value === "dismissed" || value === "all") {
    return value;
  }

  return "pending";
}

const statusByFilter: Record<
  Exclude<OwnerReviewFilter, "all">,
  LoyaltyReviewCaseStatus
> = {
  pending: "PENDING",
  resolved: "RESOLVED",
  dismissed: "DISMISSED",
};

export async function loadOwnerReviewDirectory(
  tx: Prisma.TransactionClient,

  input: {
    filter: OwnerReviewFilter;
    query: string;
    page: number;
  },
) {
  const { filter, query, page } = input;

  // Global counts are independent of the
  // current search and dashboard reporting period.

  const grouped = await tx.loyaltyReviewCase.groupBy({
    by: ["status"],

    where: {
      programId: 1,
    },

    _count: {
      _all: true,
    },
  });

  const pending =
    grouped.find((item) => item.status === "PENDING")?._count._all ?? 0;

  const resolved =
    grouped.find((item) => item.status === "RESOLVED")?._count._all ?? 0;

  const dismissed =
    grouped.find((item) => item.status === "DISMISSED")?._count._all ?? 0;

  const conditions: Prisma.LoyaltyReviewCaseWhereInput[] = [];

  if (filter !== "all") {
    conditions.push({
      status: statusByFilter[filter],
    });
  }

  if (query) {
    const numericQuery = query.replace(/^#/, "");

    const numericId = /^\d+$/.test(numericQuery) ? Number(numericQuery) : null;

    const validId =
      numericId !== null &&
      Number.isSafeInteger(numericId) &&
      numericId > 0 &&
      numericId <= 2_147_483_647;

    const searchConditions: Prisma.LoyaltyReviewCaseWhereInput[] = [];

    if (validId) {
      searchConditions.push({ id: numericId }, { saleId: numericId });
    }

    if (query.length >= 2) {
      searchConditions.push({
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
      });
    }

    if (searchConditions.length === 0) {
      return {
        counts: {
          pending,
          resolved,
          dismissed,
          total: pending + resolved + dismissed,
        },

        cases: [],
        hasNextPage: false,
      };
    }

    conditions.push({
      OR: searchConditions,
    });
  }

  // Filter before pagination.
  // Do not expose internal metadata or audit
  // snapshots in the directory.

  const cases = await tx.loyaltyReviewCase.findMany({
    where: {
      programId: 1,
      AND: conditions,
    },

    select: {
      id: true,
      type: true,
      status: true,
      reason: true,
      saleId: true,
      createdAt: true,
      resolvedAt: true,

      member: {
        select: {
          customer: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },

      resolvedBy: {
        select: {
          id: true,
          name: true,
        },
      },
    },

    orderBy: [{ createdAt: "desc" }, { id: "desc" }],

    skip: (page - 1) * PAGE_SIZE,

    take: PAGE_SIZE + 1,
  });

  return {
    counts: {
      pending,
      resolved,
      dismissed,

      total: pending + resolved + dismissed,
    },

    cases: cases.slice(0, PAGE_SIZE),

    hasNextPage: cases.length > PAGE_SIZE,
  };
}
