import { randomBytes } from "node:crypto";
import type { LoyaltyMember, Prisma } from "@/generated/prisma/client";

import {
  isLoyaltyReferralCampaignEnabled,
  isValidLoyaltyReferralCode,
} from "./referral-code";
import { loadLoyaltyCustomerSession } from "./session-service";

export async function loadOrCreateLoyaltyReferralCode(
  tx: Prisma.TransactionClient,
  token: string | undefined,
  now: Date,
) {
  if (!isLoyaltyReferralCampaignEnabled()) {
    return { success: false, reason: "REFERRAL_UNAVAILABLE" } as const;
  }

  const session = await loadLoyaltyCustomerSession(tx, token, now);
  if (!session)
    return { success: false, reason: "AUTHENTICATION_REQUIRED" } as const;
  if (
    session.program.status !== "ACTIVE" ||
    session.program.referralCampaignPaused
  ) {
    return { success: false, reason: "REFERRAL_UNAVAILABLE" } as const;
  }

  const where = { memberId: session.member.id };
  const existing = await tx.loyaltyReferralCode.findUnique({
    where,
    select: { code: true },
  });
  if (existing) return { success: true, code: existing.code } as const;

  // Session loading holds the membership lock, so repeat requests reuse one link.
  const { code } = await tx.loyaltyReferralCode.create({
    data: { ...where, code: randomBytes(16).toString("base64url") },
    select: { code: true },
  });
  return { success: true, code } as const;
}

// Enrollment calls this after verifying the phone and confirming new-customer status.
export async function recordLoyaltyReferral(
  tx: Prisma.TransactionClient,
  input: {
    code: string;
    referredMember: Pick<LoyaltyMember, "id" | "customerId" | "verifiedPhone">;
  },
) {
  const { code, referredMember } = input;
  if (!isLoyaltyReferralCampaignEnabled() || !isValidLoyaltyReferralCode(code))
    return;

  const link = await tx.loyaltyReferralCode.findUnique({
    where: { code },
    select: {
      member: {
        select: {
          id: true,
          customerId: true,
          status: true,
          verifiedPhone: true,
        },
      },
    },
  });
  const referrer = link?.member;
  if (
    !referrer ||
    referrer.status !== "ACTIVE" ||
    !referrer.verifiedPhone ||
    referrer.id === referredMember.id ||
    referrer.customerId === referredMember.customerId ||
    referrer.verifiedPhone === referredMember.verifiedPhone
  ) {
    return;
  }

  await tx.loyaltyReferral.create({
    data: {
      referredMemberId: referredMember.id,
      referrerMemberId: referrer.id,
    },
  });
}
