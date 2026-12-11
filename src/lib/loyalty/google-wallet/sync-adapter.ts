import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { isLoyaltyWalletSyncEnabled } from "../wallet-config";
import { hashLoyaltyWalletContent } from "../wallet-content";
import type {
  LoyaltyWalletSyncAdapter,
  LoyaltyWalletSyncClaim,
} from "../wallet-sync-adapter";
import { loadLoyaltyWalletSyncData } from "../wallet-sync-data";
import { requestLoyaltyGoogleWalletAccessToken } from "./access-token";
import { createLoyaltyGoogleWalletApiClient } from "./api-client";
import { getLoyaltyGoogleWalletConfig } from "./config";
import { buildLoyaltyGoogleWalletObject } from "./loyalty-object";
import { synchronizeLoyaltyGoogleWalletObject } from "./object-sync";
import { loadLoyaltyGoogleWalletServiceAccount } from "./service-account";

const configurationError = {
  success: false,
  reason: "CONFIGURATION_ERROR",
  retryable: false,
} as const;

const temporaryFailure = {
  success: false,
  reason: "PROVIDER_TEMPORARY_ERROR",
  retryable: true,
} as const;

async function confirmLoyaltyGoogleWalletWrite(
  tx: Prisma.TransactionClient,
  claim: LoyaltyWalletSyncClaim,
  target: { passId: string; revision: number; externalId: string },
): Promise<boolean> {
  const { passId, revision, externalId } = target;

  if (!isLoyaltyWalletSyncEnabled()) {
    return false;
  }

  // Reload under the shared program and membership locks.
  const current = await loadLoyaltyWalletSyncData(tx, {
    passId,
    now: new Date(),
  });

  if (
    !current ||
    current.pass.provider !== "GOOGLE" ||
    current.pass.revision !== revision ||
    hashLoyaltyWalletContent(current) !== claim.contentHash ||
    (current.pass.externalId !== null && current.pass.externalId !== externalId)
  ) {
    return false;
  }

  const job = await tx.loyaltyWalletSyncJob.findFirst({
    where: {
      id: claim.jobId,
      passId,
      status: "PROCESSING",
      lockToken: claim.lockToken,
      targetRevision: revision,
    },
    select: { id: true },
  });

  if (!job) {
    return false;
  }

  if (current.pass.externalId === null) {
    await tx.loyaltyWalletPass.update({
      where: { id: passId },
      data: { externalId },
    });
  }

  return true;
}

export function createLoyaltyGoogleWalletSyncAdapter(
  prisma: PrismaClient,
): LoyaltyWalletSyncAdapter {
  return {
    provider: "GOOGLE",

    async synchronize(data, claim) {
      if (data.pass.provider !== "GOOGLE") {
        return configurationError;
      }

      let config: ReturnType<typeof getLoyaltyGoogleWalletConfig>;
      let account: ReturnType<typeof loadLoyaltyGoogleWalletServiceAccount>;

      try {
        config = getLoyaltyGoogleWalletConfig();
        account = loadLoyaltyGoogleWalletServiceAccount();
      } catch {
        return configurationError;
      }

      if (!config || !account) {
        return configurationError;
      }

      const object = buildLoyaltyGoogleWalletObject(config, data);

      if (data.pass.externalId !== null && data.pass.externalId !== object.id) {
        return configurationError;
      }

      let token: string;

      try {
        token = await requestLoyaltyGoogleWalletAccessToken(account);
      } catch (error) {
        return error instanceof Error &&
          error.message === "LOYALTY_GOOGLE_WALLET_TOKEN_TEMPORARY_FAILURE"
          ? temporaryFailure
          : configurationError;
      }

      const client = createLoyaltyGoogleWalletApiClient(token);
      const result = await synchronizeLoyaltyGoogleWalletObject(
        client,
        object,
        () =>
          prisma.$transaction(
            (tx) =>
              confirmLoyaltyGoogleWalletWrite(tx, claim, {
                passId: data.pass.id,
                revision: data.pass.revision,
                externalId: object.id,
              }),
            {
              isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
              maxWait: 5000,
              timeout: 10000,
            },
          ),
      );

      switch (result.status) {
        case "SYNCED":
        case "ABSENT":
          return { success: true };
        case "STALE_SNAPSHOT":
        case "TEMPORARY_FAILURE":
          return temporaryFailure;
        case "RATE_LIMITED":
          return {
            success: false,
            reason: "PROVIDER_RATE_LIMITED",
            retryable: true,
          };
        case "CLASS_MISMATCH":
        case "REJECTED":
          return {
            success: false,
            reason: "PROVIDER_REJECTED",
            retryable: false,
          };
        case "CONFLICT":
        case "NOT_FOUND":
        case "OUTCOME_UNCERTAIN":
          return {
            success: false,
            reason: "PROVIDER_OUTCOME_UNCERTAIN",
            retryable: false,
          };
      }
    },
  };
}
