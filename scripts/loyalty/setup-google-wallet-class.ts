import { requestLoyaltyGoogleWalletAccessToken } from "../../src/lib/loyalty/google-wallet/access-token";
import { createLoyaltyGoogleWalletApiClient } from "../../src/lib/loyalty/google-wallet/api-client";
import { getLoyaltyGoogleWalletConfig } from "../../src/lib/loyalty/google-wallet/config";
import { buildLoyaltyGoogleWalletClass } from "../../src/lib/loyalty/google-wallet/loyalty-class";
import { loadLoyaltyGoogleWalletServiceAccount } from "../../src/lib/loyalty/google-wallet/service-account";

function reportClass(classId: string, reviewStatus: string | null) {
  const knownStatuses = [
    "DRAFT",
    "UNDER_REVIEW",
    "APPROVED",
    "REJECTED",
    "REVIEW_STATUS_UNSPECIFIED",
  ];
  const normalized =
    reviewStatus === "underReview"
      ? "UNDER_REVIEW"
      : reviewStatus?.toUpperCase();
  const status =
    normalized && knownStatuses.includes(normalized) ? normalized : "UNKNOWN";

  console.log(`Google Wallet class ${classId}: ${status}`);
}

async function main() {
  const config = getLoyaltyGoogleWalletConfig();
  const account = loadLoyaltyGoogleWalletServiceAccount();

  if (!config || !account) {
    throw new Error("LOYALTY_GOOGLE_WALLET_DISABLED");
  }

  const token = await requestLoyaltyGoogleWalletAccessToken(account);
  const client = createLoyaltyGoogleWalletApiClient(token);
  const existing = await client.getClass(config.classId);

  if (existing.status === "OK") {
    reportClass(config.classId, existing.reviewStatus);
    return;
  }

  if (existing.status !== "NOT_FOUND") {
    throw new Error(`GOOGLE_WALLET_CLASS_LOOKUP_${existing.status}`);
  }

  if (!process.argv.includes("--create")) {
    console.log(`Google Wallet class ${config.classId} was not found.`);
    return;
  }

  const created = await client.insertClass(
    buildLoyaltyGoogleWalletClass(config),
  );

  if (created.status === "OK") {
    reportClass(config.classId, created.reviewStatus);
    return;
  }

  if (created.status === "CONFLICT" || created.status === "OUTCOME_UNCERTAIN") {
    const confirmed = await client.getClass(config.classId);

    if (confirmed.status === "OK") {
      reportClass(config.classId, confirmed.reviewStatus);
      return;
    }

    throw new Error("GOOGLE_WALLET_CLASS_CREATION_UNCONFIRMED");
  }

  throw new Error(`GOOGLE_WALLET_CLASS_CREATION_${created.status}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  const safeCode = /^(LOYALTY_GOOGLE_WALLET|GOOGLE_WALLET_CLASS)_[A-Z_]+$/.test(
    message,
  );

  console.error(safeCode ? message : "GOOGLE_WALLET_CLASS_SETUP_FAILED");
  process.exitCode = 1;
});
