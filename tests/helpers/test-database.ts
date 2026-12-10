// Validate the isolated database used by integration tests.
export function getSafeTestDatabaseUrl(): string {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Integration tests require NODE_ENV=test.");
  }

  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("Test database is not configured.");
  }

  const url = new URL(connectionString);

  // Allow only the explicitly approved local PostgreSQL database.
  const isSafeLocalDatabase =
    url.protocol === "postgresql:" &&
    url.hostname === "127.0.0.1" &&
    url.port === "5433" &&
    url.username === "teff_local" &&
    url.pathname === "/teff_rewards_history_test" &&
    url.search === "?sslmode=disable" &&
    url.hash === "" &&
    process.env.VERCEL !== "1" &&
    !process.env.VERCEL_ENV &&
    !process.env.VERCEL_TARGET_ENV;

  if (isSafeLocalDatabase) {
    return connectionString;
  }

  const endpoint = url.hostname.replace(/-pooler(?=\.)/, "");

  // Financial tests must never connect to the Neon production branch.
  const productionEndpoint =
    "ep-misty-bird-ax2o1u0v.c-4.us-east-2.aws.neon.tech";

  const developmentEndpoint =
    "ep-ancient-cherry-ax0y0y4q.c-4.us-east-2.aws.neon.tech";

  if (endpoint === productionEndpoint || endpoint !== developmentEndpoint) {
    throw new Error("Unsafe integration test database.");
  }

  return connectionString;
}
