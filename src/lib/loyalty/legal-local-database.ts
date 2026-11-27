import type { Prisma } from "@/generated/prisma/client";

import { LOCAL_REWARDS_LEGAL_VERSIONS } from "./legal-documents";

const allowedDatabases = new Set([
  "teff_rewards_test",
  "teff_rewards_history_test",
]);

export async function assertLocalLegalVersionDatabase(
  tx: Prisma.TransactionClient,
  termsVersion: string,
): Promise<void> {
  // Production legal versions do not require
  // the isolated local database exception.

  if (termsVersion !== LOCAL_REWARDS_LEGAL_VERSIONS.termsVersion) {
    return;
  }

  if (
    process.env.NODE_ENV !== "development" &&
    process.env.NODE_ENV !== "test"
  ) {
    throw new Error("LOYALTY_UNSAFE_LOCAL_LEGAL_VERSION");
  }

  let url: URL;

  try {
    url = new URL(process.env.DATABASE_URL ?? "");
  } catch {
    throw new Error("LOYALTY_UNSAFE_LOCAL_LEGAL_VERSION");
  }

  const databaseName = url.pathname.slice(1);

  if (
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    url.port !== "5433" ||
    url.username !== "teff_local" ||
    !allowedDatabases.has(databaseName) ||
    url.search !== "?sslmode=disable"
  ) {
    throw new Error("LOYALTY_UNSAFE_LOCAL_LEGAL_VERSION");
  }

  const identity = await tx.$queryRaw<{ database: string }[]>`
    SELECT current_database() AS database
  `;

  if (identity[0]?.database !== databaseName) {
    throw new Error("LOYALTY_UNSAFE_LOCAL_LEGAL_DATABASE");
  }
}
