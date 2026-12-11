import "server-only";

import type { Prisma } from "@/generated/prisma/client";

import type { RewardsReportingRange } from "./owner-reporting-period";
import { REFERRAL_QUALIFYING_PURCHASE } from "./referral-code";

type PaidVisitCounts = {
  buyers: bigint;
  firstVisits: bigint;
  observedFirstVisits: bigint;
  returnedIn30Days: bigint;
};

type ReferralCounts = {
  signups: bigint;
  qualifyingVisits: bigint;
  redeemed: bigint;
  netQualifiedSales: bigint;
};

export async function loadOwnerRewardsCampaigns(
  tx: Prisma.TransactionClient,
  range: RewardsReportingRange,
  now: Date,
) {
  // Use paid checkout sales, including purchases below the stamp threshold.
  // Multiple appointments on the same sale still count as one visit.
  const [paid] = await tx.$queryRaw<PaidVisitCounts[]>`
    WITH paid_visits AS (
      SELECT DISTINCT member."id" AS member_id, sale."id" AS sale_id,
        sale."createdAt" AS paid_at,
        ((sale."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota')::date AS paid_day
      FROM "LoyaltyMember" member
      JOIN "Appointment" appointment ON appointment."customerId" = member."customerId"
      JOIN "SaleAppointment" link ON link."appointmentId" = appointment."id"
      JOIN "Sale" sale ON sale."id" = link."saleId"
      WHERE appointment."status" = 'COMPLETED'
        AND sale."createdAt" >= member."enrolledAt"
        AND sale."createdAt" <= ${now}
        AND sale."createdAt" < ${range.endExclusive}::timestamp + INTERVAL '30 days'
        AND EXISTS (
          SELECT 1 FROM "Payment" payment
          WHERE payment."saleId" = sale."id" AND payment."amount" > 0
        )
        AND sale."finalTotal" > COALESCE((
          SELECT MAX(refund."cumulativeRefundedAmount") FROM "SaleRefund" refund
          WHERE refund."saleId" = sale."id" AND refund."refundedAt" <= ${now}
        ), 0)
        AND NOT EXISTS (
          SELECT 1 FROM "SaleAppointment" other_link
          JOIN "Appointment" other ON other."id" = other_link."appointmentId"
          WHERE other_link."saleId" = sale."id"
            AND (other."customerId" <> member."customerId" OR other."status" <> 'COMPLETED')
        )
    ),
    first_visits AS (
      SELECT member_id, MIN(paid_at) AS first_at, MIN(paid_day) AS first_day
      FROM paid_visits
      GROUP BY member_id
      HAVING MIN(paid_at) >= ${range.start}
        AND MIN(paid_at) < ${range.endExclusive}
    )
    SELECT
      (SELECT COUNT(DISTINCT member_id) FROM paid_visits
        WHERE paid_at >= ${range.start} AND paid_at < ${range.endExclusive}) AS "buyers",
      COUNT(*) AS "firstVisits",
      COUNT(*) FILTER (WHERE first_at + INTERVAL '30 days' <= ${now}) AS "observedFirstVisits",
      COUNT(*) FILTER (
        WHERE first_at + INTERVAL '30 days' <= ${now} AND EXISTS (
          SELECT 1 FROM paid_visits next_visit
          WHERE next_visit.member_id = first_visits.member_id
            AND next_visit.paid_day > first_visits.first_day
            AND next_visit.paid_at <= first_visits.first_at + INTERVAL '30 days'
        )
      ) AS "returnedIn30Days"
    FROM first_visits
  `;

  // Attribute the cohort to the invitee's verified signup. Sum only recorded
  // eligible refund allocations on the purchase that triggered the reward.
  const [referrals] = await tx.$queryRaw<ReferralCounts[]>`
    WITH cohort AS (
      SELECT referral."rewardId" AS reward_id, CASE
        WHEN visit."status" = 'QUALIFIED' AND visit."reversedAt" IS NULL
          THEN visit."qualifyingAmount" - COALESCE((
            SELECT SUM(item."refundedAmount")
            FROM "SaleRefundItem" item
            JOIN "SaleRefund" refund ON refund."id" = item."refundId"
            WHERE refund."saleId" = referral."qualifyingSaleId"
              AND refund."refundedAt" <= ${now}
              AND item."loyaltyEligible"
          ), 0)
        ELSE 0
      END AS net_amount
      FROM "LoyaltyReferral" referral
      LEFT JOIN "LoyaltyQualifyingVisit" visit
        ON visit."memberId" = referral."referredMemberId"
        AND visit."saleId" = referral."qualifyingSaleId"
        AND visit."visitedAt" <= ${now}
      WHERE referral."createdAt" >= ${range.start}
        AND referral."createdAt" < ${range.endExclusive}
        AND referral."createdAt" <= ${now}
    )
    SELECT COUNT(*) AS "signups",
      COUNT(*) FILTER (WHERE net_amount >= ${REFERRAL_QUALIFYING_PURCHASE}) AS "qualifyingVisits",
      COUNT(*) FILTER (
        WHERE net_amount >= ${REFERRAL_QUALIFYING_PURCHASE} AND EXISTS (
          SELECT 1 FROM "LoyaltyRedemption" redemption
          WHERE redemption."rewardId" = cohort.reward_id
            AND redemption."status" = 'COMPLETED'
            AND redemption."reversedAt" IS NULL
            AND redemption."redeemedAt" <= ${now}
        )
      ) AS "redeemed",
      COALESCE(SUM(net_amount) FILTER (WHERE net_amount >= ${REFERRAL_QUALIFYING_PURCHASE}), 0)
        AS "netQualifiedSales"
    FROM cohort
  `;

  const observedFirstVisits = Number(paid.observedFirstVisits);
  const returnedIn30Days = Number(paid.returnedIn30Days);

  return {
    buyers: Number(paid.buyers),
    firstVisits: Number(paid.firstVisits),
    observedFirstVisits,
    returnedIn30Days,
    returnRate: observedFirstVisits
      ? Math.round((returnedIn30Days / observedFirstVisits) * 100)
      : null,
    referrals: {
      signups: Number(referrals.signups),
      qualifyingVisits: Number(referrals.qualifyingVisits),
      redeemed: Number(referrals.redeemed),
      netQualifiedSales: Number(referrals.netQualifiedSales),
    },
  };
}

export type OwnerRewardsCampaigns = Awaited<ReturnType<typeof loadOwnerRewardsCampaigns>>;
