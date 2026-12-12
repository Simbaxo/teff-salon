import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { appendLoyaltyAudit } from "./audit-repository";
import { loadLoyaltyProgram } from "./program-repository";

type CampaignUpdate = {
  actorUserId: number;
  expectedVersion: number;
  campaign: "BIRTHDAY" | "REFERRAL";
  paused: boolean;
};

export async function updateOwnerRewardsCampaign(
  tx: Prisma.TransactionClient,
  input: CampaignUpdate,
) {
  const { actorUserId, expectedVersion, campaign, paused } = input;

  if (
    !Number.isInteger(actorUserId) ||
    actorUserId < 1 ||
    actorUserId > 2_147_483_647
  ) {
    return { success: false, code: "NOT_AUTHORIZED" } as const;
  }

  const actor = await tx.user.findUnique({
    where: { id: actorUserId },
    select: { role: true, active: true },
  });

  if (!actor?.active || actor.role !== "OWNER") {
    return { success: false, code: "NOT_AUTHORIZED" } as const;
  }

  // Serialize settings changes with enrollment and birthday issuance.
  const configuration = await loadLoyaltyProgram(tx, "EXCLUSIVE");
  if (!configuration.success) {
    return { success: false, code: "PROGRAM_NOT_CONFIGURED" } as const;
  }

  const program = configuration.data;
  if (program.version !== expectedVersion || program.version >= 2_147_483_647) {
    return { success: false, code: "VERSION_CONFLICT" } as const;
  }

  const field =
    campaign === "BIRTHDAY"
      ? "birthdayCampaignPaused"
      : "referralCampaignPaused";

  if (program[field] === paused) {
    return { success: true, changed: false, version: program.version } as const;
  }

  const version = program.version + 1;
  const result = await tx.loyaltyProgram.updateMany({
    where: { id: program.id, version: program.version },
    data: { [field]: paused, version },
  });

  if (result.count !== 1) {
    return { success: false, code: "VERSION_CONFLICT" } as const;
  }

  const label = campaign === "BIRTHDAY" ? "cumpleaños" : "referidos";
  const audit = await appendLoyaltyAudit(tx, {
    action: "PROGRAM_UPDATED",
    actorUserId,
    entityType: "LoyaltyProgram",
    entityId: program.id,
    description: `Campaña de ${label} ${paused ? "pausada" : "reanudada"}.`,
    previousState: { [field]: program[field], version: program.version },
    newState: { [field]: paused, version },
    programVersion: version,
    idempotencyKey: `loyalty-audit:program-version:${version}`,
  });

  if (audit.duplicate) {
    throw new Error("LOYALTY_CAMPAIGN_UPDATE_AUDIT_CONFLICT");
  }

  return { success: true, changed: true, version } as const;
}
