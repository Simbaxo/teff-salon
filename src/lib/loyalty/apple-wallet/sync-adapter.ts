import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { LoyaltyWalletSyncAdapter } from "../wallet-sync-adapter";
import type { LoyaltyWalletSyncResult } from "../wallet-sync-outcome";
import {
  createAppleWalletApnsClient,
  type AppleWalletPushResult,
} from "./apns-client";
import { removeInactiveLoyaltyAppleWalletDevice } from "./device-repository";
import {
  listLoyaltyAppleWalletPushTargets,
  prepareLoyaltyAppleWalletPush,
  saveLoyaltyAppleWalletPushCheckpoint,
} from "./push-repository";

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 5000,
  timeout: 10000,
};

const temporaryFailure = {
  success: false,
  reason: "PROVIDER_TEMPORARY_ERROR",
  retryable: true,
} as const;

const configurationError = {
  success: false,
  reason: "CONFIGURATION_ERROR",
  retryable: false,
} as const;

function summarizePushResults(
  results: ReadonlySet<AppleWalletPushResult>,
): LoyaltyWalletSyncResult {
  // APNs pushes are refresh hints. Repeating a hint after an uncertain
  // response is safe because the device fetches the authoritative pass.
  if (results.has("TEMPORARY_FAILURE") || results.has("OUTCOME_UNCERTAIN")) {
    return temporaryFailure;
  }

  if (results.has("RATE_LIMITED")) {
    return {
      success: false,
      reason: "PROVIDER_RATE_LIMITED",
      retryable: true,
    };
  }

  if (results.has("REJECTED") || results.has("INVALID_TOKEN_FORMAT")) {
    return {
      success: false,
      reason: "PROVIDER_REJECTED",
      retryable: false,
    };
  }

  return { success: true };
}

export function createLoyaltyAppleWalletSyncAdapter(
  prisma: PrismaClient,
  createClient: typeof createAppleWalletApnsClient = createAppleWalletApnsClient,
): LoyaltyWalletSyncAdapter {
  return {
    provider: "APPLE",

    async synchronize(data, claim) {
      if (data.pass.provider !== "APPLE") {
        return configurationError;
      }

      const passId = data.pass.id;
      const publication = await prisma.$transaction(
        (tx) =>
          prepareLoyaltyAppleWalletPush(tx, {
            ...claim,
            passId,
            revision: data.pass.revision,
          }),
        transactionOptions,
      );

      if (publication.status === "STALE_SNAPSHOT") {
        return temporaryFailure;
      }

      if (publication.status !== "READY") {
        return configurationError;
      }

      const { targets, hasMore } = await listLoyaltyAppleWalletPushTargets(
        prisma,
        passId,
        publication.afterDeviceId,
      );

      if (targets.length === 0) {
        return { success: true };
      }

      let client: ReturnType<typeof createAppleWalletApnsClient>;

      try {
        client = createClient();
      } catch {
        return configurationError;
      }

      const results = new Set<AppleWalletPushResult>();

      try {
        const responses = await Promise.all(
          targets.map(async (target) => ({
            target,
            result: await client.send(target.device.pushToken),
          })),
        );

        const inactiveTargets = responses.filter(
          ({ result }) => result === "TOKEN_INACTIVE",
        );

        for (const { result } of responses) {
          results.add(result);
        }

        if (inactiveTargets.length > 0) {
          // The page is ordered by device ID, so cleanup takes locks consistently.
          await prisma.$transaction(async (tx) => {
            for (const { target } of inactiveTargets) {
              const removed = await removeInactiveLoyaltyAppleWalletDevice(tx, {
                deviceId: target.deviceId,
                ...target.device,
              });

              if (!removed) {
                results.add("TEMPORARY_FAILURE");
              }
            }
          }, transactionOptions);
        }

        const result = summarizePushResults(results);

        if (!result.success || !hasMore) {
          return result;
        }

        const lastTarget = targets[targets.length - 1];
        await saveLoyaltyAppleWalletPushCheckpoint(prisma, {
          jobId: claim.jobId,
          lockToken: claim.lockToken,
          passId,
          revision: data.pass.revision,
          afterDeviceId: lastTarget.deviceId,
        });

        // The outcome recorder also handles a lost claim or a newer revision.
        return { success: false, reason: "APPLE_PUSH_CONTINUATION" };
      } finally {
        client.close();
      }
    },
  };
}
