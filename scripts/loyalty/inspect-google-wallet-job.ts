import { requestLoyaltyGoogleWalletAccessToken } from "../../src/lib/loyalty/google-wallet/access-token";
import { createLoyaltyGoogleWalletApiClient } from "../../src/lib/loyalty/google-wallet/api-client";
import {
  buildLoyaltyGoogleWalletObjectId,
  getLoyaltyGoogleWalletConfig,
} from "../../src/lib/loyalty/google-wallet/config";
import { buildLoyaltyGoogleWalletObject } from "../../src/lib/loyalty/google-wallet/loyalty-object";
import { confirmLoyaltyGoogleWalletRedaction } from "../../src/lib/loyalty/google-wallet/recovery";
import { loadLoyaltyGoogleWalletServiceAccount } from "../../src/lib/loyalty/google-wallet/service-account";
import { isValidLoyaltyWalletPassId } from "../../src/lib/loyalty/wallet-security";
import { LOYALTY_WALLET_SYNC_FAILURE_REASONS } from "../../src/lib/loyalty/wallet-sync-outcome";

async function main() {
  const [, , passId, option, ...extraArgs] = process.argv;

  if (
    extraArgs.length > 0 ||
    (option !== undefined &&
      option !== "--confirm-redacted" &&
      option !== "--repair-redaction")
  ) {
    throw new Error("GOOGLE_WALLET_INSPECTION_INVALID_ARGUMENTS");
  }

  if (!isValidLoyaltyWalletPassId(passId)) {
    throw new Error("GOOGLE_WALLET_INSPECTION_INVALID_PASS_ID");
  }

  const url = new URL(process.env.DATABASE_URL ?? "");

  if (
    process.env.NODE_ENV !== "test" ||
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    url.port !== "5433" ||
    url.username !== "teff_local" ||
    url.pathname !== "/teff_rewards_history_test" ||
    url.search !== "?sslmode=disable"
  ) {
    throw new Error("GOOGLE_WALLET_INSPECTION_REQUIRES_LOCAL_DATABASE");
  }

  const { prisma } = await import("../../src/lib/prisma");

  try {
    const job = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;

      const [database] = await tx.$queryRaw<
        { name: string; username: string }[]
      >`
        SELECT current_database() AS name, current_user AS username
      `;

      if (
        database?.name !== "teff_rewards_history_test" ||
        database.username !== "teff_local"
      ) {
        throw new Error("GOOGLE_WALLET_INSPECTION_WRONG_DATABASE");
      }

      return tx.loyaltyWalletSyncJob.findFirst({
        where: { passId, status: "FAILED", pass: { provider: "GOOGLE" } },
        select: {
          attempts: true,
          targetRevision: true,
          updatedAt: true,
          lastError: true,
          pass: {
            select: {
              externalId: true,
              status: true,
              syncedRevision: true,
              authenticationTokenVersion: true,
            },
          },
        },
      });
    });

    if (!job) {
      console.log("No failed Google Wallet job found for this pass.");
      return;
    }

    const config = getLoyaltyGoogleWalletConfig();
    const account = loadLoyaltyGoogleWalletServiceAccount();

    if (!config || !account) {
      throw new Error("GOOGLE_WALLET_INSPECTION_PROVIDER_DISABLED");
    }

    const externalId = buildLoyaltyGoogleWalletObjectId(config, passId);

    if (job.pass.externalId !== null && job.pass.externalId !== externalId) {
      throw new Error("GOOGLE_WALLET_INSPECTION_ISSUER_MISMATCH");
    }

    const client = createLoyaltyGoogleWalletApiClient(
      await requestLoyaltyGoogleWalletAccessToken(account),
    );
    let remote = await client.getObject(externalId);

    if (option === "--repair-redaction") {
      if (
        remote.status !== "OK" ||
        remote.classId !== config.classId ||
        !remote.objectSummary ||
        remote.objectSummary.state === "UNKNOWN"
      ) {
        throw new Error("GOOGLE_WALLET_INSPECTION_REPAIR_REMOTE_UNVERIFIED");
      }

      if (
        remote.objectSummary.state !== "INACTIVE" ||
        remote.objectSummary.hasMemberFields
      ) {
        const current = await prisma.loyaltyWalletSyncJob.findFirst({
          where: {
            passId,
            status: "FAILED",
            targetRevision: job.targetRevision,
            updatedAt: job.updatedAt,
            lockToken: null,
            lockedAt: null,
            lastError: {
              in: ["PROVIDER_OUTCOME_UNCERTAIN", "PROCESSING_TIMEOUT"],
            },
            pass: {
              provider: "GOOGLE",
              status: "REVOKED",
              revokedAt: { not: null },
              externalId,
              revision: job.targetRevision,
            },
          },
          select: { id: true },
        });

        if (!current) {
          throw new Error(
            "GOOGLE_WALLET_INSPECTION_REPAIR_LOCAL_STATE_CHANGED",
          );
        }

        const replacement = buildLoyaltyGoogleWalletObject(config, {
          status: "UNAVAILABLE",
          pass: {
            id: passId,
            provider: "GOOGLE",
            status: "REVOKED",
            externalId,
            revision: job.targetRevision,
            authenticationTokenVersion: job.pass.authenticationTokenVersion,
          },
          programStatus: "ACTIVE",
        });

        const repaired = await client.replaceObject(replacement);

        if (repaired.status !== "OK") {
          throw new Error(`GOOGLE_WALLET_INSPECTION_REPAIR_${repaired.status}`);
        }

        remote = await client.getObject(externalId);
      }
    }

    if (option !== undefined) {
      const result = await prisma.$transaction((tx) =>
        confirmLoyaltyGoogleWalletRedaction(tx, {
          config,
          passId,
          observedRevision: job.targetRevision,
          observedJobUpdatedAt: job.updatedAt,
          remote,
          now: new Date(),
        }),
      );

      console.log(`Google Wallet redaction confirmation: ${result}`);

      if (result !== "COMPLETED") {
        process.exitCode = 1;
      }

      return;
    }

    console.log(
      JSON.stringify(
        {
          local: {
            passStatus: job.pass.status,
            attempts: job.attempts,
            targetRevision: job.targetRevision,
            syncedRevision: job.pass.syncedRevision,
            lastError:
              LOYALTY_WALLET_SYNC_FAILURE_REASONS.find(
                (reason) => reason === job.lastError,
              ) ?? "UNKNOWN",
          },
          google:
            remote.status === "OK"
              ? {
                  status: remote.status,
                  classMatches: remote.classId === config.classId,
                  ...remote.objectSummary,
                }
              : { status: remote.status },
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  const safeCode =
    /^(GOOGLE_WALLET_INSPECTION|LOYALTY_GOOGLE_WALLET)_[A-Z_]+$/.test(message);

  console.error(safeCode ? message : "GOOGLE_WALLET_INSPECTION_FAILED");
  process.exitCode = 1;
});
