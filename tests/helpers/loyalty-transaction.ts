import { isDeepStrictEqual } from "node:util";

import {
  Prisma,
  type LoyaltyStamp,
  type LoyaltyReward,
  type LoyaltyMember,
  type LoyaltyQualifyingVisit,
  type LoyaltyAuditLog,
  type LoyaltyRedemption,
  type LoyaltyReviewCase,
} from "../../src/generated/prisma/client";

export type LoyaltyTestCustomerReference = {
  customerId: number;
  customer: {
    name: string;
  };
};

export type LoyaltyTestSale = {
  id: number;
  subtotal: number;
  discountTotal: number;
  finalTotal: number;

  saleAppointments: {
    appointment: LoyaltyTestCustomerReference;
  }[];

  lineItems: {
    itemType: string;
    unitPrice: number;
    appointment: LoyaltyTestCustomerReference | null;
  }[];
};

export type LoyaltyTestState = {
  member: LoyaltyMember;
  stamps: LoyaltyStamp[];
  rewards: LoyaltyReward[];
  visits: LoyaltyQualifyingVisit[];
  audits: LoyaltyAuditLog[];

  sales: LoyaltyTestSale[];
  redemptions: LoyaltyRedemption[];
  reviewCases: LoyaltyReviewCase[];
};

export type LoyaltyTestTransactionOptions = {
  failRewardWrite?: boolean;
  failStampWrite?: boolean;
  failVisitWrite?: boolean;
  failVisitUpdate?: boolean;
  visitUpdateConflict?: boolean;
  failActivityUpdate?: boolean;
  activityUpdateConflict?: boolean;
  failStampUpdate?: boolean;
  failConsumption?: boolean;
  failAuditAction?: string;

  failReviewCaseWrite?: boolean;
  failReviewRestrictionRead?: boolean;
  failReviewCaseUpdate?: boolean;
  reviewCaseUpdateConflict?: boolean;

  reviewProgramVersion?: number;

  reviewActors?: {
    id: number;
    role: "OWNER" | "RECEPTIONIST" | "TECHNICIAN";
    active: boolean;
  }[];

  failRedemptionWrite?: boolean;
  failRedemptionUpdate?: boolean;
  redemptionUpdateConflict?: boolean;
  failRewardUpdate?: boolean;
  rewardUpdateConflict?: boolean;
};

type StampFilter = {
  id?: number | { in: number[] };
  memberId?: number;
  rewardId?: number | null;
  visitDate?: string;
  earnedAt?: { gt: Date };
  status?: string | { in: string[] };
  consumedAt?: Date | null;
  expiredAt?: Date | null;
  reversedAt?: Date | null;
};

function matchesStamp(stamp: LoyaltyStamp, where: StampFilter): boolean {
  if (typeof where.id === "number") {
    if (stamp.id !== where.id) {
      return false;
    }
  } else if (where.id) {
    if (!where.id.in.includes(stamp.id)) {
      return false;
    }
  }

  if (typeof where.status === "string") {
    if (stamp.status !== where.status) {
      return false;
    }
  } else if (where.status) {
    if (!where.status.in.includes(stamp.status)) {
      return false;
    }
  }

  return (
    (where.memberId === undefined || stamp.memberId === where.memberId) &&
    (where.rewardId === undefined || stamp.rewardId === where.rewardId) &&
    (where.visitDate === undefined || stamp.visitDate === where.visitDate) &&
    (where.earnedAt === undefined ||
      stamp.earnedAt > where.earnedAt.gt) &&
    (where.consumedAt === undefined || isDeepStrictEqual(stamp.consumedAt, where.consumedAt)) &&
    (where.expiredAt === undefined || isDeepStrictEqual(stamp.expiredAt, where.expiredAt)) &&
    (where.reversedAt === undefined || isDeepStrictEqual(stamp.reversedAt, where.reversedAt))
  );
}

function nextId(records: { id: number }[]): number {
  return Math.max(0, ...records.map((record) => record.id)) + 1;
}

export function createLoyaltyTestDatabase(
  initialMember: LoyaltyMember,
  initialState: Partial<Omit<LoyaltyTestState, "member">> = {},
) {
  let state: LoyaltyTestState = structuredClone({
    member: initialMember,
    stamps: initialState.stamps ?? [],
    rewards: initialState.rewards ?? [],
    visits: initialState.visits ?? [],
    audits: initialState.audits ?? [],

    sales: initialState.sales ?? [],
    redemptions: initialState.redemptions ?? [],
    reviewCases: initialState.reviewCases ?? [],
  });

  const calls: string[] = [];

  function snapshot(): LoyaltyTestState {
    return structuredClone(state);
  }

  async function transaction<T>(
    now: Date,
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
    options: LoyaltyTestTransactionOptions = {},
  ): Promise<T> {
    // Each simulated transaction operates on
    // an isolated copy of committed state.
    const working = structuredClone(state);

    calls.push("BEGIN");

    const tx = {
      loyaltyProgram: {
        findUnique: async (args: {
          where: { id: number };
        }) => {
          calls.push("FIND_REVIEW_PROGRAM");

          if (args.where.id !== 1) {
            return null;
          }

          return {
            id: 1,
            version: options.reviewProgramVersion ?? 1,
          };
        },
      },

      user: {
        findUnique: async (args: {
          where: { id: number };
        }) => {
          calls.push("FIND_REVIEW_ACTOR");

          const actors = options.reviewActors ?? [
            { id: 7, role: "RECEPTIONIST", active: true },
            { id: 8, role: "OWNER", active: true },
            { id: 9, role: "OWNER", active: true },
          ];

          return structuredClone(
            actors.find(
              (actor) => actor.id === args.where.id
            ) ?? null
          );
        },
      },

      loyaltyStamp: {
        findUnique: async (args: {
          where: {
            memberId_saleId?: {
              memberId: number;
              saleId: number;
            };
            id_memberId?: {
              id: number;
              memberId: number;
            };
          };
        }) => {
          calls.push("FIND_SALE_STAMP");

          if (args.where.id_memberId) {
            const identity = args.where.id_memberId;

            return structuredClone(
              working.stamps.find(
                (stamp) =>
                  stamp.id === identity.id &&
                  stamp.memberId === identity.memberId
              ) ?? null
            );
          }

          if (!args.where.memberId_saleId) {
            throw new Error(
              "Unsupported simulated stamp lookup"
            );
          }

          const identity = args.where.memberId_saleId;

          return structuredClone(
            working.stamps.find(
              (stamp) =>
                stamp.memberId === identity.memberId &&
                stamp.saleId === identity.saleId,
            ) ?? null,
          );
        },

        findMany: async (args: {
          where: StampFilter;
          orderBy?: unknown;
          take?: number;
        }) => {
          calls.push("FIND_STAMPS");

          const records = working.stamps.filter((stamp) =>
            matchesStamp(stamp, args.where),
          );

          if (Array.isArray(args.orderBy)) {
            records.sort(
              (a, b) =>
                a.earnedAt.getTime() - b.earnedAt.getTime() || a.id - b.id,
            );
          } else {
            records.sort((a, b) => a.id - b.id);
          }

          return structuredClone(records.slice(0, args.take ?? records.length));
        },

        count: async (args: { where: StampFilter }) => {
          calls.push("COUNT_STAMPS");

          return working.stamps.filter((stamp) =>
            matchesStamp(stamp, args.where),
          ).length;
        },

        create: async (args: {
          data: Omit<
            LoyaltyStamp,
            | "id"
            | "rewardId"
            | "consumedAt"
            | "expiredAt"
            | "reversedAt"
            | "reason"
            | "createdAt"
            | "updatedAt"
          >;
        }) => {
          calls.push("CREATE_STAMP");

          if (options.failStampWrite) {
            throw new Error("Simulated stamp write failure");
          }

          const record: LoyaltyStamp = {
            ...args.data,
            id: nextId(working.stamps),
            rewardId: null,
            consumedAt: null,
            expiredAt: null,
            reversedAt: null,
            reason: null,
            createdAt: now,
            updatedAt: now,
          };

          working.stamps.push(record);

          return structuredClone(record);
        },

        updateMany: async (args: {
          where: StampFilter;
          data: Partial<LoyaltyStamp>;
        }) => {
          calls.push(
            args.data.status === "CONSUMED"
              ? "CONSUME_STAMPS"
              : "UPDATE_STAMPS",
          );

          if (options.failStampUpdate) {
            throw new Error(
              "Simulated stamp update failure"
            );
          }

          if (options.failConsumption && args.data.status === "CONSUMED") {
            return { count: 0 };
          }

          const records = working.stamps.filter((stamp) =>
            matchesStamp(stamp, args.where),
          );

          for (const stamp of records) {
            Object.assign(stamp, args.data, {
              updatedAt: now,
            });
          }

          return {
            count: records.length,
          };
        },
      },

      loyaltyQualifyingVisit: {
        updateMany: async (args: {
          where: Partial<LoyaltyQualifyingVisit>;
          data: Partial<LoyaltyQualifyingVisit>;
        }) => {
          calls.push("UPDATE_VISIT");

          if (options.failVisitUpdate) {
            throw new Error(
              "Simulated qualifying visit update failure"
            );
          }

          if (options.visitUpdateConflict) {
            return { count: 0 };
          }

          const records = working.visits.filter(
            (visit) =>
              Object.entries(args.where).every(
                ([key, value]) =>
                  isDeepStrictEqual(
                    visit[key as keyof LoyaltyQualifyingVisit],
                    value
                  )
              )
          );

          for (const visit of records) {
            Object.assign(visit, args.data, {
              updatedAt: now,
            });
          }

          return { count: records.length };
        },

        findFirst: async (args: {
          where: {
            memberId: number;
            status: string;
          };
          orderBy?: unknown;
        }) => {
          calls.push("FIND_LATEST_VISIT");

          const records = working.visits
            .filter(
              (visit) =>
                visit.memberId === args.where.memberId &&
                visit.status === args.where.status
            )
            .sort(
              (a, b) =>
                b.visitedAt.getTime() -
                  a.visitedAt.getTime() ||
                b.id - a.id
            );

          return structuredClone(records[0] ?? null);
        },

        findUnique: async (args: {
          where: {
            memberId_saleId: {
              memberId: number;
              saleId: number;
            };
          };
        }) => {
          calls.push("FIND_VISIT");

          const identity = args.where.memberId_saleId;

          return structuredClone(
            working.visits.find(
              (visit) =>
                visit.memberId === identity.memberId &&
                visit.saleId === identity.saleId,
            ) ?? null,
          );
        },

        create: async (args: {
          data: Omit<
            LoyaltyQualifyingVisit,
            "id" | "reversedAt" | "reversalReason" | "createdAt" | "updatedAt"
          >;
        }) => {
          calls.push("CREATE_VISIT");

          if (options.failVisitWrite) {
            throw new Error("Simulated visit write failure");
          }

          const record: LoyaltyQualifyingVisit = {
            ...args.data,
            id: nextId(working.visits),
            reversedAt: null,
            reversalReason: null,
            createdAt: now,
            updatedAt: now,
          };

          working.visits.push(record);

          return structuredClone(record);
        },
      },

      loyaltyMember: {
        findUnique: async (args: {
          where: {
            id: number;
          };
        }) => {
          calls.push("LOAD_MEMBER");

          return working.member.id === args.where.id
            ? structuredClone(working.member)
            : null;
        },

        updateMany: async (args: {
          where: {
            id: number;
            customerId: number;
            status: string;
            lastQualifyingVisitAt: Date | null;
          };
          data: {
            lastQualifyingVisitAt: Date | null;
          };
        }) => {
          calls.push("UPDATE_ACTIVITY");

          if (options.failActivityUpdate) {
            throw new Error(
              "Simulated membership activity update failure"
            );
          }

          if (options.activityUpdateConflict) {
            return { count: 0 };
          }

          const member = working.member;

          if (
            member.id !== args.where.id ||
            member.customerId !== args.where.customerId ||
            member.status !== args.where.status ||
            !isDeepStrictEqual(
              member.lastQualifyingVisitAt,
              args.where.lastQualifyingVisitAt,
            )
          ) {
            return { count: 0 };
          }

          Object.assign(member, args.data, {
            updatedAt: now,
          });

          return { count: 1 };
        },
      },

      customer: {
        findUnique: async (args: {
          where: {
            id: number;
          };
        }) => {
          calls.push("FIND_CUSTOMER");

          if (working.member.customerId !== args.where.id) {
            return null;
          }

          return {
            id: working.member.customerId,
            phone: working.member.verifiedPhone,
          };
        },
      },

      sale: {
        findFirst: async (args: {
          where: {
            id: number;
            OR: [
              {
                saleAppointments: {
                  some: {
                    appointment: {
                      customerId: number;
                    };
                  };
                };
              },
              {
                lineItems: {
                  some: {
                    appointment: {
                      customerId: number;
                    };
                  };
                };
              },
            ];
          };
        }) => {
          calls.push("FIND_ASSOCIATED_SALE");

          const appointmentCustomerId =
            args.where.OR[0].saleAppointments.some
              .appointment.customerId;

          const lineItemCustomerId =
            args.where.OR[1].lineItems.some
              .appointment.customerId;

          return structuredClone(
            working.sales.find(
              (sale) =>
                sale.id === args.where.id &&
                (
                  sale.saleAppointments.some(
                    (link) =>
                      link.appointment.customerId ===
                        appointmentCustomerId
                  ) ||
                  sale.lineItems.some(
                    (item) =>
                      item.appointment?.customerId ===
                        lineItemCustomerId
                  )
                )
            ) ?? null
          );
        },

        findUnique: async (args: {
          where: {
            id: number;
          };
        }) => {
          calls.push("FIND_SALE");

          return structuredClone(
            working.sales.find((sale) => sale.id === args.where.id) ?? null,
          );
        },

        findMany: async (args: {
          where: {
            id?: {
              not: number;
            };

            OR: [
              {
                saleAppointments: {
                  some: {
                    appointment: {
                      customerId: number;
                    };
                  };
                };
              },
              {
                lineItems: {
                  some: {
                    appointment: {
                      customerId: number;
                    };
                  };
                };
              },
            ];
          };

          select: {
            lineItems: {
              where: {
                itemType: {
                  in: string[];
                };
                unitPrice: {
                  gt: number;
                };
              };
            };
          };
        }) => {
          calls.push("FIND_PURCHASE_HISTORY");

          const appointmentCustomerId =
            args.where.OR[0].saleAppointments.some.appointment.customerId;

          const lineItemCustomerId =
            args.where.OR[1].lineItems.some.appointment.customerId;

          const itemFilter = args.select.lineItems.where;

          const records = working.sales
            .filter(
              (sale) =>
                sale.id !== args.where.id?.not &&
                (sale.saleAppointments.some(
                  (link) =>
                    link.appointment.customerId === appointmentCustomerId,
                ) ||
                  sale.lineItems.some(
                    (item) =>
                      item.appointment?.customerId === lineItemCustomerId,
                  )),
            )
            .sort((a, b) => a.id - b.id)
            .map((sale) => ({
              id: sale.id,

              saleAppointments: sale.saleAppointments,

              lineItems: sale.lineItems
                .filter(
                  (item) =>
                    itemFilter.itemType.in.includes(item.itemType) &&
                    item.unitPrice > itemFilter.unitPrice.gt,
                )
                .map((item) => ({
                  appointment: item.appointment,
                })),
            }));

          return structuredClone(records);
        },

        create: async (args: { data: LoyaltyTestSale }) => {
          calls.push("CREATE_SALE");

          if (working.sales.some((sale) => sale.id === args.data.id)) {
            throw new Error("Simulated duplicate sale identifier");
          }

          const record = structuredClone(args.data);

          working.sales.push(record);

          return structuredClone(record);
        },
      },

      loyaltyRedemption: {
        updateMany: async (args: {
          where: {
            id: number;
            memberId: number;
            rewardId: number;
            saleId: number;
            status: string;
            redeemedAt: Date;
            reversedAt: null;
            reversalReason: null;
            reviewReason: null;
          };
          data: Partial<LoyaltyRedemption>;
        }) => {
          calls.push("UPDATE_REDEMPTION");

          if (options.failRedemptionUpdate) {
            throw new Error(
              "Simulated redemption update failure"
            );
          }

          if (options.redemptionUpdateConflict) {
            return { count: 0 };
          }

          const where = args.where;

          const records = working.redemptions.filter(
            (record) =>
              record.id === where.id &&
              record.memberId === where.memberId &&
              record.rewardId === where.rewardId &&
              record.saleId === where.saleId &&
              record.status === where.status &&
              record.redeemedAt.getTime() ===
                where.redeemedAt.getTime() &&
              record.reversedAt === where.reversedAt &&
              record.reversalReason === where.reversalReason &&
              record.reviewReason === where.reviewReason
          );

          for (const record of records) {
            Object.assign(record, args.data, {
              updatedAt: now,
            });
          }

          return { count: records.length };
        },

        findUnique: async (args: {
          where: {
            id?: number;
            saleId?: number;
            idempotencyKey?: string;

            id_memberId?: {
              id: number;
              memberId: number;
            };
          };
        }) => {
          calls.push("FIND_REDEMPTION");

          const where = args.where;

          return structuredClone(
            working.redemptions.find(
              (record) =>
                (where.id === undefined || record.id === where.id) &&
                (
                  where.id_memberId === undefined ||
                  (
                    record.id === where.id_memberId.id &&
                    record.memberId === where.id_memberId.memberId
                  )
                ) &&
                (where.saleId === undefined ||
                  record.saleId === where.saleId) &&
                (where.idempotencyKey === undefined ||
                  record.idempotencyKey === where.idempotencyKey),
            ) ?? null,
          );
        },

        findMany: async (args: {
          where: {
            memberId?: number;
            rewardId?: number;
            redemptionDate?: string;

            status?: {
              in: string[];
            };
          };

          take?: number;
        }) => {
          calls.push("FIND_REDEMPTIONS");

          const where = args.where;

          const records = working.redemptions
            .filter(
              (record) =>
                (where.memberId === undefined ||
                  record.memberId === where.memberId) &&
                (where.rewardId === undefined ||
                  record.rewardId === where.rewardId) &&
                (where.redemptionDate === undefined ||
                  record.redemptionDate === where.redemptionDate) &&
                (where.status === undefined ||
                  where.status.in.includes(record.status)),
            )
            .sort((a, b) => a.id - b.id);

          return structuredClone(records.slice(0, args.take ?? records.length));
        },

        create: async (args: {
          data: Omit<
            LoyaltyRedemption,
            | "id"
            | "reversedAt"
            | "reversalReason"
            | "reviewReason"
            | "createdAt"
            | "updatedAt"
          >;
        }) => {
          calls.push("CREATE_REDEMPTION");

          if (options.failRedemptionWrite) {
            throw new Error("Simulated redemption write failure");
          }

          const record: LoyaltyRedemption = {
            ...args.data,

            id: nextId(working.redemptions),

            reversedAt: null,
            reversalReason: null,
            reviewReason: null,

            createdAt: now,
            updatedAt: now,
          };

          if (
            working.redemptions.some(
              (existing) =>
                existing.saleId === record.saleId ||
                existing.idempotencyKey === record.idempotencyKey,
            )
          ) {
            throw new Error("Simulated duplicate redemption");
          }

          const effectiveStatuses = ["COMPLETED", "REQUIRES_REVIEW"];

          if (
            effectiveStatuses.includes(record.status) &&
            working.redemptions.some(
              (existing) =>
                effectiveStatuses.includes(existing.status) &&
                (existing.rewardId === record.rewardId ||
                  (existing.memberId === record.memberId &&
                    existing.redemptionDate === record.redemptionDate)),
            )
          ) {
            throw new Error("Simulated effective redemption conflict");
          }

          working.redemptions.push(record);

          return structuredClone(record);
        },
      },

      loyaltyReward: {
        findMany: async (args: {
          where: {
            memberId: number;
            type?: string;
            status?: string;

            issuedAt?: {
              lte: Date;
            };

            expiresAt?: {
              gt: Date;
            };

            redeemedAt?: null;
            expiredAt?: null;
            revokedAt?: null;
          };

          take?: number;
        }) => {
          const where = args.where;

          calls.push(
            where.type === "WELCOME"
              ? "FIND_WELCOME"
              : "FIND_AVAILABLE_REWARDS",
          );

          const records = working.rewards.filter(
            (reward) =>
              reward.memberId === where.memberId &&
              (where.type === undefined || reward.type === where.type) &&
              (where.status === undefined || reward.status === where.status) &&
              (where.issuedAt === undefined ||
                reward.issuedAt <= where.issuedAt.lte) &&
              (where.expiresAt === undefined ||
                reward.expiresAt > where.expiresAt.gt) &&
              (where.redeemedAt === undefined ||
                reward.redeemedAt === where.redeemedAt) &&
              (where.expiredAt === undefined ||
                reward.expiredAt === where.expiredAt) &&
              (where.revokedAt === undefined ||
                reward.revokedAt === where.revokedAt),
          );

          if (where.type === "WELCOME") {
            records.sort((a, b) => a.id - b.id);
          } else {
            records.sort(
              (a, b) =>
                a.earnedAt.getTime() - b.earnedAt.getTime() || a.id - b.id,
            );
          }

          return structuredClone(records.slice(0, args.take ?? records.length));
        },

        findUnique: async (args: {
          where: {
            id?: number;
            idempotencyKey?: string;

            id_memberId?: {
              id: number;
              memberId: number;
            };
          };
        }) => {
          calls.push("FIND_REWARD");

          const where = args.where;

          return structuredClone(
            working.rewards.find(
              (reward) =>
                (where.id === undefined || reward.id === where.id) &&
                (where.idempotencyKey === undefined ||
                  reward.idempotencyKey === where.idempotencyKey) &&
                (where.id_memberId === undefined ||
                  (reward.id === where.id_memberId.id &&
                    reward.memberId === where.id_memberId.memberId)),
            ) ?? null,
          );
        },

        create: async (args: {
          data: Omit<
            LoyaltyReward,
            | "id"
            | "redeemedAt"
            | "expiredAt"
            | "revokedAt"
            | "reason"
            | "createdAt"
            | "updatedAt"
          >;
        }) => {
          calls.push("CREATE_REWARD");

          if (options.failRewardWrite) {
            throw new Error("Simulated reward write failure");
          }

          const reward: LoyaltyReward = {
            ...args.data,

            id: nextId(working.rewards),

            redeemedAt: null,
            expiredAt: null,
            revokedAt: null,
            reason: null,

            createdAt: now,
            updatedAt: now,
          };

          working.rewards.push(reward);

          return structuredClone(reward);
        },

        updateMany: async (args: {
          where: {
            id: number;
            memberId: number;
            status: string;

            redeemedAt: Date | null;
            expiredAt: null;
            revokedAt: null;

            issuedAt?: {
              lte: Date;
            };

            expiresAt: Date | {
              gt: Date;
            };
          };

          data: Partial<LoyaltyReward>;
        }) => {
          calls.push("UPDATE_REWARD");

          if (options.failRewardUpdate) {
            throw new Error("Simulated reward update failure");
          }

          if (options.rewardUpdateConflict) {
            return { count: 0 };
          }

          const where = args.where;

          const records = working.rewards.filter(
            (reward) =>
              reward.id === where.id &&
              reward.memberId === where.memberId &&
              reward.status === where.status &&
              (reward.redeemedAt?.getTime() ?? null) ===
                (where.redeemedAt?.getTime() ?? null) &&
              reward.expiredAt === where.expiredAt &&
              reward.revokedAt === where.revokedAt &&
              (
                where.issuedAt === undefined ||
                reward.issuedAt <= where.issuedAt.lte
              ) &&
              (
                where.expiresAt instanceof Date
                  ? reward.expiresAt.getTime() ===
                    where.expiresAt.getTime()
                  : reward.expiresAt > where.expiresAt.gt
              ),
          );

          for (const reward of records) {
            Object.assign(reward, args.data, {
              updatedAt: now,
            });
          }

          return {
            count: records.length,
          };
        },
      },

      loyaltyReviewCase: {
        findMany: async (args: {
          where: {
            programId: number;
            status: string;

            OR?: {
              memberId?: number;
              saleId?: number;
            }[];

            saleId?: {
              in: number[];
            };
          };
        }) => {
          const where = args.where;

          calls.push(
            where.saleId
              ? "FIND_HISTORICAL_REVIEW_RESTRICTIONS"
              : "FIND_REVIEW_RESTRICTIONS"
          );

          if (options.failReviewRestrictionRead) {
            throw new Error(
              "Simulated review restriction lookup failure"
            );
          }

          if (!where.OR && !where.saleId) {
            throw new Error(
              "Unsupported simulated review restriction lookup"
            );
          }

          return structuredClone(
            working.reviewCases
              .filter((record) => {
                if (
                  record.programId !== where.programId ||
                  record.status !== where.status
                ) {
                  return false;
                }

                if (where.saleId) {
                  return where.saleId.in.includes(
                    record.saleId
                  );
                }

                return where.OR!.some(
                  (condition) =>
                    (
                      condition.memberId !== undefined &&
                      record.memberId === condition.memberId
                    ) ||
                    (
                      condition.saleId !== undefined &&
                      record.saleId === condition.saleId
                    )
                );
              })
              .sort((a, b) => a.id - b.id)
          );
        },

        updateMany: async (args: {
          where: Partial<LoyaltyReviewCase>;
          data: Partial<LoyaltyReviewCase>;
        }) => {
          calls.push("UPDATE_REVIEW_CASE");

          if (options.failReviewCaseUpdate) {
            throw new Error(
              "Simulated review case update failure"
            );
          }

          if (options.reviewCaseUpdateConflict) {
            return { count: 0 };
          }

          const records = working.reviewCases.filter(
            (record) =>
              Object.entries(args.where).every(
                ([key, value]) =>
                  isDeepStrictEqual(
                    record[key as keyof LoyaltyReviewCase],
                    value
                  )
              )
          );

          for (const record of records) {
            if (record.status !== "PENDING") {
              throw new Error(
                "Simulated closed review case protection"
              );
            }

            Object.assign(record, args.data, {
              updatedAt: now,
            });
          }

          return { count: records.length };
        },

        findUnique: async (args: {
          where: {
            id?: number;
            idempotencyKey?: string;
          };
        }) => {
          calls.push("FIND_REVIEW_CASE");

          if (
            args.where.id === undefined &&
            args.where.idempotencyKey === undefined
          ) {
            throw new Error(
              "Unsupported simulated review case lookup"
            );
          }

          return structuredClone(
            working.reviewCases.find(
              (record) =>
                (
                  args.where.id === undefined ||
                  record.id === args.where.id
                ) &&
                (
                  args.where.idempotencyKey === undefined ||
                  record.idempotencyKey ===
                    args.where.idempotencyKey
                )
            ) ?? null
          );
        },

        create: async (args: {
          data: Omit<
            LoyaltyReviewCase,
            | "id"
            | "resolvedAt"
            | "resolvedByUserId"
            | "resolutionNote"
            | "createdAt"
            | "updatedAt"
          >;
        }) => {
          calls.push("CREATE_REVIEW_CASE");

          if (options.failReviewCaseWrite) {
            throw new Error(
              "Simulated review case write failure"
            );
          }

          if (
            working.reviewCases.some(
              (record) =>
                record.idempotencyKey ===
                  args.data.idempotencyKey
            )
          ) {
            throw new Error(
              "Simulated duplicate review case"
            );
          }

          const record: LoyaltyReviewCase = {
            ...args.data,

            id: nextId(working.reviewCases),

            resolvedAt: null,
            resolvedByUserId: null,
            resolutionNote: null,

            createdAt: now,
            updatedAt: now,
          };

          working.reviewCases.push(record);

          return structuredClone(record);
        },
      },

      loyaltyAuditLog: {
        findMany: async (args: {
          where: {
            memberId?: number;
            action?: string;

            idempotencyKey: {
              in?: string[];
              startsWith?: string;
            };
          };
        }) => {
          const where = args.where;
          const key = where.idempotencyKey;

          if (
            !key ||
            (key.in === undefined &&
              key.startsWith === undefined)
          ) {
            throw new Error(
              "Unsupported simulated audit lookup"
            );
          }

          calls.push(
            key.startsWith !== undefined
              ? "FIND_RECOVERY_AUDITS"
              : "FIND_RESOLUTION_AUDITS"
          );

          return structuredClone(
            working.audits.filter(
              (audit) =>
                (where.memberId === undefined ||
                  audit.memberId === where.memberId) &&
                (where.action === undefined ||
                  audit.action === where.action) &&
                (key.in === undefined ||
                  key.in.includes(audit.idempotencyKey)) &&
                (key.startsWith === undefined ||
                  audit.idempotencyKey.startsWith(
                    key.startsWith
                  ))
            )
          );
        },

        findUnique: async (args: {
          where: {
            idempotencyKey: string;
          };
        }) => {
          calls.push("FIND_AUDIT");

          return structuredClone(
            working.audits.find(
              (audit) => audit.idempotencyKey === args.where.idempotencyKey,
            ) ?? null,
          );
        },

        create: async (args: { data: Record<string, unknown> }) => {
          calls.push(`AUDIT:${args.data.action}`);

          if (options.failAuditAction === args.data.action) {
            throw new Error("Simulated audit write failure");
          }

          const audit = {
            ...args.data,

            previousState:
              args.data.previousState === Prisma.DbNull
                ? null
                : args.data.previousState,

            newState:
              args.data.newState === Prisma.DbNull ? null : args.data.newState,

            metadata:
              args.data.metadata === Prisma.DbNull ? null : args.data.metadata,

            id: nextId(working.audits),
            createdAt: now,
          } as unknown as LoyaltyAuditLog;

          working.audits.push(audit);

          return structuredClone(audit);
        },
      },
    } as unknown as Prisma.TransactionClient;

    try {
      const result = await callback(tx);

      const detachedResult = structuredClone(result);

      // Commit only when every operation succeeds.
      state = structuredClone(working);

      calls.push("COMMIT");

      return detachedResult;
    } catch (error) {
      // Discard all uncommitted changes.
      calls.push("ROLLBACK");

      throw error;
    }
  }

  return {
    transaction,
    snapshot,
    calls,
  };
}
