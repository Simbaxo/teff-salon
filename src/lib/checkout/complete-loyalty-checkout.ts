import type { Prisma } from "@/generated/prisma/client";
import { redeemLoyaltyReward } from "@/lib/loyalty/redeem-reward";
import { issueReferralRewardForCheckout } from "@/lib/loyalty/referral-issuance";
import { accumulateLoyaltyStamp } from "@/lib/loyalty/stamp-accumulation";
import { issueAvailableLoyaltyMilestones } from "@/lib/loyalty/milestone-issuance";
import { canPerformLoyaltyOperation } from "@/lib/loyalty/program-permissions";
import { getLoyaltyLocalDate } from "@/lib/loyalty/dates";
import type { LoyaltyFailureReason } from "@/lib/loyalty/types";
import { createLoyaltyNotifications } from "@/lib/loyalty/notification-repository";
import { buildLoyaltyNotificationTemplate } from "@/lib/loyalty/notification-templates";
import { runOptionalLoyaltyNotification } from "@/lib/loyalty/notification-safety";
import { scheduleOptionalLoyaltyWalletSync } from "@/lib/loyalty/wallet-sync-safety";
import {
  LoyaltyCheckoutRejected,
  type PreparedLoyaltyCheckout,
} from "./prepare-loyalty-checkout";

export type CompleteLoyaltyCheckoutInput = {
  prepared: PreparedLoyaltyCheckout;

  saleId: number;
  actorUserId: number;

  serviceDate: Date;
  now: Date;
};

export type CompletedLoyaltyCheckout = {
  memberId: number;

  redeemedRewardId: number | null;
  loyaltyDiscountTotal: number;
  protectedCommissionBaseAmount: number;

  stampAwarded: boolean;
  stampId: number | null;
  stampReason: LoyaltyFailureReason | null;

  qualifyingVisitRecorded: boolean;

  issuedRewardIds: number[];
  issuedRewardCount: number;
};

function isValidId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;
}

// Finalize loyalty activity within the existing
// checkout transaction.
//
// The caller must hold the payroll, appointment,
// program and membership locks.
//
// No independent transactions or external services
// are permitted here.

export async function completeLoyaltyCheckout(
  tx: Prisma.TransactionClient,
  input: CompleteLoyaltyCheckoutInput,
): Promise<CompletedLoyaltyCheckout> {
  const { prepared, saleId, actorUserId, serviceDate, now } = input;

  const {
    program,
    member,
    customerId,
    requestedRewardId,
    purchase,
    financials,
  } = prepared;

  if (
    !isValidId(saleId) ||
    !isValidId(actorUserId) ||
    !isValidId(customerId) ||
    member.customerId !== customerId
  ) {
    throw new Error("LOYALTY_INVALID_CHECKOUT_IDENTITY");
  }

  if (
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime()) ||
    !(serviceDate instanceof Date) ||
    !Number.isFinite(serviceDate.getTime())
  ) {
    throw new Error("LOYALTY_INVALID_CHECKOUT_TIMESTAMP");
  }

  // Verify the staff account within the transaction.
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

  if (
    !actor ||
    !actor.active ||
    (actor.role !== "OWNER" && actor.role !== "RECEPTIONIST")
  ) {
    throw new LoyaltyCheckoutRejected(
      "LOYALTY_ACTOR_NOT_AUTHORIZED",
      "No tienes autorización para procesar TEFF Rewards.",
    );
  }

  // Confirm that the persisted sale matches the
  // financial values approved during preparation.

  const sale = await tx.sale.findUnique({
    where: {
      id: saleId,
    },
    select: {
      id: true,
      subtotal: true,
      discountTotal: true,
      finalTotal: true,

      saleAppointments: {
        select: {
          appointment: {
            select: {
              customerId: true,
              date: true,
              status: true,
            },
          },
        },
      },
    },
  });

  if (
    !sale ||
    sale.subtotal !== financials.subtotal ||
    sale.discountTotal !== financials.discountTotal ||
    sale.finalTotal !== financials.finalTotal
  ) {
    throw new Error("LOYALTY_CHECKOUT_SALE_MISMATCH");
  }

  if (
    sale.saleAppointments.length === 0 ||
    sale.saleAppointments.some(
      ({ appointment }) =>
        appointment.customerId !== customerId ||
        appointment.date.getTime() !== serviceDate.getTime() ||
        appointment.status !== "COMPLETED",
    )
  ) {
    throw new Error("LOYALTY_CHECKOUT_CUSTOMER_MISMATCH");
  }

  const result: CompletedLoyaltyCheckout = {
    memberId: member.id,

    redeemedRewardId: null,

    loyaltyDiscountTotal: financials.loyaltyDiscountTotal,

    protectedCommissionBaseAmount: financials.protectedCommissionBaseAmount,

    stampAwarded: false,
    stampId: null,
    stampReason: null,

    qualifyingVisitRecorded: false,

    issuedRewardIds: [],
    issuedRewardCount: 0,
  };

  // Appointment dates represent calendar dates
  // stored at UTC midnight.

  const appointmentDay = serviceDate.toISOString().slice(0, 10);

  const currentDay = getLoyaltyLocalDate(now);

  const sameDayCheckout = appointmentDay === currentDay;

  // Do not redeem rewards retroactively.
  if (requestedRewardId !== null && !sameDayCheckout) {
    throw new LoyaltyCheckoutRejected(
      "LOYALTY_HISTORICAL_CHECKOUT_RESTRICTED",
      "No se pueden redimir recompensas en ventas de fechas anteriores.",
    );
  }

  // Redeem the selected reward before issuing
  // any benefits earned from the current purchase.

  if (requestedRewardId !== null) {
    const redemption = await redeemLoyaltyReward(tx, {
      program,
      member,
      customerId,
      saleId,
      requestedRewardId,

      recordedByUserId: actorUserId,

      subtotal: financials.subtotal,
      eligibleSubtotal: purchase.eligibleSubtotal,

      regularDiscountTotal: financials.regularDiscountTotal,

      expectedLoyaltyDiscount: financials.loyaltyDiscountTotal,

      expectedProtectedCommissionBaseAmount:
        financials.protectedCommissionBaseAmount,

      now,
    });

    result.redeemedRewardId = redemption.reward.id;
  }

  // Paused programs honor existing rewards but
  // do not generate new stamps or milestones.

  if (!canPerformLoyaltyOperation(program.status, "EARN_STAMP")) {
    if (result.redeemedRewardId !== null) {
      await scheduleOptionalLoyaltyWalletSync(tx, {
        memberId: member.id,
        now,
      });
    }

    return result;
  }

  // Historical purchases must use the separate
  // OWNER-controlled reconciliation workflow.

  if (!sameDayCheckout) {
    return result;
  }

  const accumulation = await accumulateLoyaltyStamp(tx, {
    program,
    member,
    customerId,
    saleId,

    visitAt: now,
    now,

    saleCompleted: true,

    purchase,

    usedLoyaltyReward: requestedRewardId !== null,

    actorUserId,
  });

  result.stampAwarded = accumulation.status === "AWARDED";

  result.stampId = accumulation.stamp?.id ?? null;

  result.stampReason = accumulation.reason;

  result.qualifyingVisitRecorded = accumulation.qualifyingVisit !== null;

  if (prepared.pendingReferral && accumulation.qualifyingVisit) {
    await issueReferralRewardForCheckout(tx, {
      referral: prepared.pendingReferral,
      program,
      visit: accumulation.qualifyingVisit,
      actorUserId,
      now,
    });
  }

  // A new reward must be issued using the updated
  // membership activity, not the original snapshot.

  if (
    accumulation.status === "AWARDED" &&
    canPerformLoyaltyOperation(program.status, "ISSUE_REWARD")
  ) {
    const milestones = await issueAvailableLoyaltyMilestones(tx, {
      program,
      member: accumulation.member,
      now,
      actorUserId,
    });

    result.issuedRewardIds = milestones.rewards.map((item) => item.reward.id);

    result.issuedRewardCount = milestones.issuedRewardCount;

    // Register one notification for each newly
    // unlocked milestone reward.

    for (const { reward } of milestones.rewards) {
      await runOptionalLoyaltyNotification(tx, () =>
        createLoyaltyNotifications(tx, {
          program,
          member: accumulation.member,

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

    // Notify ordinary stamp accumulation only
    // when no milestone reward was issued and
    // the remaining stamp balance is reliable.

    const awardedStampId = result.stampId;

    const remainingStamps = milestones.remainingAvailableStamps;

    if (
      milestones.status === "NO_REWARD" &&
      milestones.issuedRewardCount === 0 &&
      awardedStampId !== null &&
      remainingStamps !== null
    ) {
      await runOptionalLoyaltyNotification(tx, () =>
        createLoyaltyNotifications(tx, {
          program,
          member: accumulation.member,

          template: buildLoyaltyNotificationTemplate({
            type: "STAMP_EARNED",

            availableStamps: remainingStamps,

            stampsRequired: program.stampsRequired,
          }),

          stampId: awardedStampId,

          eventKey: `stamp:${awardedStampId}`,

          now,
        }),
      );
    }
  }

  // Synchronize Wallet passes only when Rewards activity changed.
  // Qualifying visits may also extend stamp expiration.
  if (
    result.redeemedRewardId !== null ||
    result.stampAwarded ||
    result.qualifyingVisitRecorded ||
    result.issuedRewardCount > 0
  ) {
    await scheduleOptionalLoyaltyWalletSync(tx, {
      memberId: member.id,
      now,
    });
  }

  return result;
}
