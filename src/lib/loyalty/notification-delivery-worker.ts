import { Prisma, type PrismaClient } from "@/generated/prisma/client";

import { loadLoyaltyProgram } from "./program-repository";

import {
  getLoyaltyNotificationDeliveryMode,
  isLocalLoyaltyNotificationDeliveryAllowed,
  isLoyaltyWhatsAppTemplateType,
} from "./notification-delivery-config";

import {
  loadPendingLoyaltyWhatsAppNotifications,
  claimLoyaltyWhatsAppNotification,
} from "./notification-delivery-queue";

import { verifyLoyaltyNotificationDelivery } from "./notification-delivery-eligibility";

import { cancelObsoleteLoyaltyNotification } from "./notification-cancellation";

import { deliverLoyaltyNotification } from "./notification-delivery-adapter";

import { recordLoyaltyNotificationOutcome } from "./notification-delivery-outcome";

import {
  recoverStuckLoyaltyNotifications,
  reconcileExhaustedLoyaltyNotifications,
} from "./notification-delivery-recovery";

import { lockLoyaltyMember } from "./locks";

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,

  maxWait: 5000,
  timeout: 15000,
};

function createStatistics() {
  return {
    candidates: 0,
    claimed: 0,
    sent: 0,
    cancelled: 0,
    skipped: 0,
    failed: 0,
    retriesScheduled: 0,
    recovered: 0,
    exhausted: 0,
    claimLost: 0,
    errors: 0,
  };
}

// Process one bounded batch of Rewards WhatsApp
// notifications.
//
// Real provider delivery is not supported yet.
//
// External delivery must always occur outside
// database transactions.

export async function runLoyaltyNotificationDeliveryWorker(
  prisma: PrismaClient,
) {
  const startedAt = new Date();

  const statistics = createStatistics();

  const mode = getLoyaltyNotificationDeliveryMode();

  if (mode === "disabled") {
    return {
      status: "disabled" as const,
      ...statistics,
      startedAt,
      finishedAt: new Date(),
    };
  }

  if (!isLocalLoyaltyNotificationDeliveryAllowed()) {
    throw new Error("LOYALTY_UNSAFE_NOTIFICATION_DELIVERY");
  }

  // Verify the actual database identity before
  // allowing any queue mutations.

  const identity = await prisma.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  if (identity[0]?.database !== "teff_rewards_history_test") {
    throw new Error("LOYALTY_DELIVERY_DATABASE_MISMATCH");
  }

  const candidates = await prisma.$transaction(async (tx) => {
    const recovered = await recoverStuckLoyaltyNotifications(tx, {
      now: new Date(),
    });

    statistics.recovered = recovered.recoveredCount;

    const exhausted = await reconcileExhaustedLoyaltyNotifications(tx);

    statistics.exhausted = exhausted.exhaustedCount;

    return loadPendingLoyaltyWhatsAppNotifications(tx, new Date());
  }, transactionOptions);

  statistics.candidates = candidates.length;

  for (const candidate of candidates) {
    try {
      // Validate and claim the notification
      // within one protected transaction.

      const claim = await prisma.$transaction(async (tx) => {
        const now = new Date();

        const configuration = await loadLoyaltyProgram(tx, "SHARED");

        if (!configuration.success) {
          throw new Error("LOYALTY_PROGRAM_UNAVAILABLE");
        }

        const program = configuration.data;

        await lockLoyaltyMember(tx, candidate.memberId);

        const notification = await tx.loyaltyNotification.findFirst({
          where: {
            id: candidate.id,
            memberId: candidate.memberId,

            channel: "WHATSAPP",
            status: "PENDING",

            lockedAt: null,
            lockToken: null,

            sentAt: null,
            deliveredAt: null,
            readAt: null,
            cancelledAt: null,

            providerMessageId: null,

            scheduledFor: {
              lte: now,
            },

            OR: [
              { nextAttemptAt: null },
              {
                nextAttemptAt: {
                  lte: now,
                },
              },
            ],
          },
        });

        if (!notification) {
          return {
            status: "SKIPPED" as const,
          };
        }

        const eligibility = await verifyLoyaltyNotificationDelivery(tx, {
          program,
          notification,
          now,
        });

        if (!eligibility.eligible) {
          const cancellation = await cancelObsoleteLoyaltyNotification(tx, {
            notificationId: notification.id,
            memberId: notification.memberId,
            reason: eligibility.reason,
            now,
          });

          return {
            status: cancellation.cancelled
              ? ("CANCELLED" as const)
              : ("SKIPPED" as const),
          };
        }

        const claimed = await claimLoyaltyWhatsAppNotification(tx, {
          notificationId: notification.id,
          memberId: notification.memberId,
          now,
        });

        if (!claimed) {
          return {
            status: "SKIPPED" as const,
          };
        }

        return {
          status: "CLAIMED" as const,
          notification: claimed,
        };
      }, transactionOptions);

      if (claim.status === "CANCELLED") {
        statistics.cancelled++;
        continue;
      }

      if (claim.status === "SKIPPED") {
        statistics.skipped++;
        continue;
      }

      if (claim.status !== "CLAIMED") {
        continue;
      }

      const notification = claim.notification;

      statistics.claimed++;

      if (
        !notification.lockToken ||
        !notification.recipientPhone ||
        !isLoyaltyWhatsAppTemplateType(notification.type)
      ) {
        throw new Error("LOYALTY_INVALID_NOTIFICATION_CLAIM");
      }

      const lockToken = notification.lockToken;

      // Revalidate immediately before delivery.
      // Consent or benefit eligibility may have
      // changed after the claim transaction.

      const ready = await prisma.$transaction(async (tx) => {
        const now = new Date();

        const configuration = await loadLoyaltyProgram(tx, "SHARED");

        if (!configuration.success) {
          throw new Error("LOYALTY_PROGRAM_UNAVAILABLE");
        }

        await lockLoyaltyMember(tx, notification.memberId);

        const current = await tx.loyaltyNotification.findFirst({
          where: {
            id: notification.id,
            memberId: notification.memberId,
            channel: "WHATSAPP",

            status: "PROCESSING",
            lockToken,

            sentAt: null,
            deliveredAt: null,
            readAt: null,
            cancelledAt: null,

            providerMessageId: null,
          },
        });

        if (!current) {
          return "CLAIM_LOST" as const;
        }

        const eligibility = await verifyLoyaltyNotificationDelivery(tx, {
          program: configuration.data,
          notification: current,
          now,
        });

        if (!eligibility.eligible) {
          const cancelled = await tx.loyaltyNotification.updateMany({
            where: {
              id: current.id,
              memberId: current.memberId,
              status: "PROCESSING",
              lockToken,

              providerMessageId: null,
              sentAt: null,
              deliveredAt: null,
              readAt: null,
              cancelledAt: null,
            },

            data: {
              status: "CANCELLED",

              cancelledAt: now,
              cancellationReason: eligibility.reason,

              lockedAt: null,
              lockToken: null,
              nextAttemptAt: null,
            },
          });

          return cancelled.count === 1
            ? ("CANCELLED" as const)
            : ("CLAIM_LOST" as const);
        }

        return "READY" as const;
      }, transactionOptions);

      if (ready === "CANCELLED") {
        statistics.cancelled++;
        continue;
      }

      if (ready === "CLAIM_LOST") {
        statistics.claimLost++;
        continue;
      }

      // Simulated provider delivery occurs
      // outside all database transactions.

      const delivery = await deliverLoyaltyNotification({
        notificationId: notification.id,

        type: notification.type,

        recipientPhone: notification.recipientPhone,

        title: notification.title,
        message: notification.message,
        actionUrl: notification.actionUrl,

        idempotencyKey: notification.idempotencyKey,
      });

      const outcome = await prisma.$transaction(
        (tx) =>
          recordLoyaltyNotificationOutcome(tx, {
            notificationId: notification.id,
            memberId: notification.memberId,

            lockToken,

            result: delivery,

            now: new Date(),
          }),
        transactionOptions,
      );

      switch (outcome.status) {
        case "SENT":
          statistics.sent++;
          break;

        case "RETRY_SCHEDULED":
          statistics.retriesScheduled++;
          break;

        case "FAILED":
          statistics.failed++;
          break;

        case "CLAIM_LOST":
          statistics.claimLost++;
          break;
      }
    } catch {
      statistics.errors++;

      // Do not automatically resend a notification
      // after an unexpected processing error.
      //
      // Interrupted claims will be reconciled
      // through the recovery service.

      console.warn("TEFF Rewards: Notification processing failed.");
    }
  }

  return {
    status:
      statistics.errors > 0 || statistics.claimLost > 0
        ? ("incomplete" as const)
        : ("completed" as const),

    ...statistics,

    startedAt,
    finishedAt: new Date(),
  };
}
