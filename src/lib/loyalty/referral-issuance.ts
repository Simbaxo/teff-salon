import type { LoyaltyQualifyingVisit, Prisma } from "@/generated/prisma/client";

import { appendLoyaltyAudit } from "./audit-repository";
import { lockLoyaltyMembers } from "./locks";
import { loadLoyaltyMemberByCustomerId } from "./member-repository";
import { isLoyaltyReferralCampaignEnabled, REFERRAL_QUALIFYING_PURCHASE } from "./referral-code";
import { prepareLoyaltyReferralReward } from "./reward-issuance";
import { persistLoyaltyReward } from "./reward-repository";
import type { LoyaltyProgramConfig } from "./types";
import { scheduleOptionalLoyaltyWalletSync } from "./wallet-sync-safety";

export type PendingLoyaltyReferral = {
  referredMemberId: number;
  referrerMemberId: number;
};

// Called after taking the shared program lock and before taking either member lock.
export async function lockPendingReferralForCheckout(
  tx: Prisma.TransactionClient,
  customerId: number,
): Promise<PendingLoyaltyReferral | null> {
  if (!isLoyaltyReferralCampaignEnabled()) return null;

  const referral = await tx.loyaltyReferral.findFirst({
    where: { referredMember: { customerId }, qualifyingSaleId: null, rewardId: null },
    select: { referredMemberId: true, referrerMemberId: true },
  });
  if (!referral) return null;

  await lockLoyaltyMembers(tx, [referral.referredMemberId, referral.referrerMemberId]);
  return referral;
}

// Final checkout calls this after recording the paid qualifying visit.
// Both memberships are locked in the same transaction as the sale and reward.
export async function issueReferralRewardForCheckout(
  tx: Prisma.TransactionClient,
  input: {
    referral: PendingLoyaltyReferral;
    program: LoyaltyProgramConfig;
    visit: LoyaltyQualifyingVisit;
    actorUserId: number;
    now: Date;
  },
): Promise<boolean> {
  const { referral, program, visit, actorUserId, now } = input;
  if (
    !isLoyaltyReferralCampaignEnabled() ||
    program.status !== "ACTIVE" ||
    visit.memberId !== referral.referredMemberId ||
    visit.source !== "CHECKOUT" ||
    visit.status !== "QUALIFIED" ||
    visit.reversedAt !== null ||
    visit.qualifyingAmount < REFERRAL_QUALIFYING_PURCHASE
  ) {
    return false;
  }

  const attribution = await tx.loyaltyReferral.findUnique({
    where: { referredMemberId: referral.referredMemberId },
    select: {
      createdAt: true,
      rewardId: true,
      qualifyingSaleId: true,
      referrerMemberId: true,
      referrerMember: { select: { customerId: true } },
    },
  });
  if (
    !attribution ||
    attribution.rewardId !== null ||
    attribution.qualifyingSaleId !== null ||
    attribution.referrerMemberId !== referral.referrerMemberId ||
    visit.visitedAt < attribution.createdAt
  ) {
    return false;
  }

  const first = await tx.loyaltyQualifyingVisit.findFirst({
    where: {
      memberId: referral.referredMemberId,
      source: "CHECKOUT",
      status: "QUALIFIED",
      reversedAt: null,
      qualifyingAmount: { gte: REFERRAL_QUALIFYING_PURCHASE },
      visitedAt: { gte: attribution.createdAt },
    },
    orderBy: [{ visitedAt: "asc" }, { id: "asc" }],
    select: { saleId: true },
  });
  if (first?.saleId !== visit.saleId) return false;

  const referrer = await loadLoyaltyMemberByCustomerId(tx, attribution.referrerMember.customerId, now);
  if (!referrer.success || referrer.data.member.id !== referral.referrerMemberId) return false;

  const prepared = prepareLoyaltyReferralReward({
    program,
    member: referrer.data.member,
    referredMemberId: referral.referredMemberId,
    now,
  });
  if (!prepared.success) return false;

  const { record } = await persistLoyaltyReward(tx, prepared.data);
  const credited = await tx.loyaltyReferral.updateMany({
    where: { ...referral, qualifyingSaleId: null, rewardId: null },
    data: { qualifyingSaleId: visit.saleId, rewardId: record.id },
  });
  if (credited.count !== 1) throw new Error("LOYALTY_REFERRAL_AWARD_CONFLICT");

  const audit = await appendLoyaltyAudit(tx, {
    memberId: referral.referrerMemberId,
    actorUserId,
    action: "REWARD_ISSUED",
    entityType: "LoyaltyReward",
    entityId: record.id,
    description: "Recompensa por invitación emitida tras una visita elegible.",
    newState: { rewardType: "REFERRAL", expiresAt: record.expiresAt.toISOString() },
    metadata: { saleId: visit.saleId },
    programVersion: record.programVersion,
    idempotencyKey: `loyalty-audit:${prepared.data.idempotencyKey}`,
  });
  if (audit.duplicate) throw new Error("LOYALTY_REFERRAL_AUDIT_CONFLICT");

  await scheduleOptionalLoyaltyWalletSync(tx, { memberId: referral.referrerMemberId, now });
  return true;
}
