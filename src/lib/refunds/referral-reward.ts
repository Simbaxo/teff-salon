import type { Prisma } from "@/generated/prisma/client";
import { appendLoyaltyAudit } from "@/lib/loyalty/audit-repository";
import { lockLoyaltyMember } from "@/lib/loyalty/locks";
import { loadLoyaltyProgram } from "@/lib/loyalty/program-repository";
import { recordLoyaltyReviewCase } from "@/lib/loyalty/review-case-repository";
import { scheduleOptionalLoyaltyWalletSync } from "@/lib/loyalty/wallet-sync-safety";
import { loadReferralRefundImpact } from "./loyalty-evidence";

// Called after the refund allocations are persisted under the sale refund lock.
export async function invalidateRefundedReferralReward(
  tx: Prisma.TransactionClient,
  input: { saleId: number; actorUserId: number; now: Date },
) {
  const { saleId, actorUserId, now } = input;
  const referral = await tx.loyaltyReferral.findUnique({
    where: { qualifyingSaleId: saleId },
    select: { rewardId: true, referrerMemberId: true, referredMemberId: true },
  });
  if (!referral?.rewardId) return;

  const impact = await loadReferralRefundImpact(tx, saleId, referral.referredMemberId);
  if (!impact) return;

  const program = await loadLoyaltyProgram(tx, "SHARED");
  if (!program.success) throw new Error("REFUND_LOYALTY_PROGRAM_UNAVAILABLE");

  const memberId = referral.referrerMemberId;
  const rewardId = referral.rewardId;
  await lockLoyaltyMember(tx, memberId);

  const reward = await tx.loyaltyReward.findUniqueOrThrow({
    where: { id_memberId: { id: rewardId, memberId } },
    select: { type: true, status: true, programVersion: true },
  });
  if (reward.type !== "REFERRAL") throw new Error("REFUND_REFERRAL_REWARD_MISMATCH");

  const reason = "La devolución dejó la compra referida por debajo del mínimo requerido.";
  if (reward.status === "REDEEMED") {
    const existing = await tx.loyaltyReviewCase.findFirst({
      where: { memberId, saleId, rewardId, type: "REDEEMED_REFERRAL_INVALIDATED" },
      select: { id: true },
    });
    if (existing) return;

    const redemptions = await tx.loyaltyRedemption.findMany({
      where: { memberId, rewardId, status: { in: ["COMPLETED", "REQUIRES_REVIEW"] } },
      select: { id: true },
      take: 2,
    });
    if (redemptions.length !== 1) throw new Error("REFUND_REFERRAL_REDEMPTION_MISMATCH");

    await recordLoyaltyReviewCase(tx, {
      ...impact,
      memberId, saleId, rewardId, redemptionId: redemptions[0].id,
      type: "REDEEMED_REFERRAL_INVALIDATED",
      reason, programVersion: program.data.version, actorUserId, now,
    });
    return;
  }

  if (reward.status !== "AVAILABLE") return;
  const updated = await tx.loyaltyReward.updateMany({
    where: { id: rewardId, memberId, status: "AVAILABLE" },
    data: { status: "REVOKED", revokedAt: now, reason },
  });
  if (updated.count !== 1) throw new Error("REFUND_REFERRAL_REVOCATION_CONFLICT");

  await appendLoyaltyAudit(tx, {
    memberId, actorUserId, action: "REWARD_REVOKED",
    entityType: "LoyaltyReward", entityId: rewardId,
    description: "Recompensa por invitación revocada tras una devolución.",
    reason, previousState: { status: "AVAILABLE" }, newState: { status: "REVOKED" },
    metadata: { saleId }, programVersion: reward.programVersion,
    idempotencyKey: `loyalty-audit:referral-reward-revoked:${rewardId}`,
  });
  await scheduleOptionalLoyaltyWalletSync(tx, { memberId, now });
}
