import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { appendLoyaltyAudit } from "./audit-repository";
import {
  isLoyaltyBirthdayCampaignEnabled,
  isLoyaltyBirthdayWhatsAppEnabled,
} from "./birthday";
import { getBirthdayRewardCandidateDates } from "./birthday-reward-dates";
import { loadLoyaltyMemberByCustomerId } from "./member-repository";
import { loadLoyaltyProgram } from "./program-repository";
import { createLoyaltyNotifications } from "./notification-repository";
import { runOptionalLoyaltyNotification } from "./notification-safety";
import { buildLoyaltyNotificationTemplate } from "./notification-templates";
import { prepareLoyaltyBirthdayReward } from "./reward-issuance";
import { persistLoyaltyReward } from "./reward-repository";
import { scheduleLoyaltyWalletSync } from "./wallet-sync-scheduler";

const batchSize = 40;

async function issueBirthdayReward(
  tx: Prisma.TransactionClient,
  candidate: { memberId: number; customerId: number },
  now: Date,
) {
  const { memberId, customerId } = candidate;
  const configuration = await loadLoyaltyProgram(tx, "SHARED");
  // Recheck under the shared lock in case the Owner paused during the scan.
  if (
    !configuration.success ||
    configuration.data.status !== "ACTIVE" ||
    configuration.data.birthdayCampaignPaused
  ) {
    return false;
  }

  const membership = await loadLoyaltyMemberByCustomerId(tx, customerId, now);
  if (!membership.success || membership.data.member.id !== memberId)
    return false;

  // Read the date after acquiring the member lock used by preference edits.
  const birthday = await tx.loyaltyMemberBirthday.findUnique({
    where: { memberId },
  });
  if (!birthday) return false;

  const prepared = prepareLoyaltyBirthdayReward({
    program: configuration.data,
    member: membership.data.member,
    birthday,
    now,
  });
  if (!prepared.success) return false;

  const previous = await tx.loyaltyReward.findUnique({
    where: { idempotencyKey: prepared.data.idempotencyKey },
    select: { id: true },
  });
  if (previous) return false;

  const { record } = await persistLoyaltyReward(tx, prepared.data);
  const audit = await appendLoyaltyAudit(tx, {
    memberId,
    action: "REWARD_ISSUED",
    entityType: "LoyaltyReward",
    entityId: record.id,
    description: "Recompensa de cumpleaños emitida.",
    newState: {
      rewardType: "BIRTHDAY",
      expiresAt: record.expiresAt.toISOString(),
    },
    programVersion: record.programVersion,
    idempotencyKey: `loyalty-audit:${prepared.data.idempotencyKey}`,
  });
  if (audit.duplicate)
    throw new Error("LOYALTY_BIRTHDAY_REWARD_AUDIT_CONFLICT");

  if (isLoyaltyBirthdayWhatsAppEnabled()) {
    await runOptionalLoyaltyNotification(tx, () =>
      createLoyaltyNotifications(tx, {
        program: configuration.data,
        member: membership.data.member,
        template: buildLoyaltyNotificationTemplate({
          type: "BIRTHDAY_REWARD",
          reward: record,
        }),
        rewardId: record.id,
        eventKey: `reward:${record.id}`,
        now,
      }),
    );
  }

  await scheduleLoyaltyWalletSync(tx, { memberId, now });
  return true;
}

export async function runLoyaltyBirthdayRewards(
  prisma: PrismaClient,
  now = new Date(),
) {
  const statistics = { issued: 0, failed: 0, completed: true };
  if (!isLoyaltyBirthdayCampaignEnabled()) return statistics;

  const program = await prisma.$transaction((tx) =>
    loadLoyaltyProgram(tx, "SHARED"),
  );
  if (
    !program.success ||
    program.data.status !== "ACTIVE" ||
    program.data.birthdayCampaignPaused
  ) {
    return statistics;
  }

  // Leave execution time for the separate reminder maintenance in this cron route.
  const monthDays = getBirthdayRewardCandidateDates(now);
  const deadline = Date.now() + 20_000;
  let afterId = 0;
  while (Date.now() < deadline) {
    const candidates = await prisma.loyaltyMemberBirthday.findMany({
      where: {
        memberId: { gt: afterId },
        monthDay: { in: monthDays },
        member: { status: "ACTIVE" },
      },
      orderBy: { memberId: "asc" },
      take: batchSize,
      select: { memberId: true, member: { select: { customerId: true } } },
    });

    for (const { memberId, member } of candidates) {
      if (Date.now() >= deadline) return { ...statistics, completed: false };
      afterId = memberId;
      try {
        const issued = await prisma.$transaction(
          (tx) =>
            issueBirthdayReward(
              tx,
              { memberId, customerId: member.customerId },
              now,
            ),
          {
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
            maxWait: 2000,
            timeout: 6000,
          },
        );
        if (issued) statistics.issued++;
      } catch {
        statistics.failed++;
        console.warn("TEFF Rewards: Birthday reward issuance failed.");
      }
    }
    if (candidates.length < batchSize) return statistics;
  }
  return { ...statistics, completed: false };
}
