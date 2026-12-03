// Restrict local financial tests to the approved PostgreSQL database.
export function getSafeLocalTestDatabaseUrl(): string {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Local integration tests require NODE_ENV=test.");
  }

  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("Local test database is not configured.");
  }

  const url = new URL(connectionString);

  const isSafeLocalDatabase =
    ["postgresql:", "postgres:"].includes(url.protocol) &&
    url.hostname === "127.0.0.1" &&
    url.port === "5433" &&
    url.pathname === "/teff_rewards_history_test" &&
    url.username === "teff_local";

  if (!isSafeLocalDatabase) {
    throw new Error("STOP: Unsafe local test database.");
  }

  return connectionString;
}
