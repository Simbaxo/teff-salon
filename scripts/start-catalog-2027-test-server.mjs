import "dotenv/config";
import { spawn } from "node:child_process";

const url = new URL(process.env.TEST_DATABASE_URL ?? "");
if (url.hostname !== "127.0.0.1" ||
    !["/teff_rewards_history_test", "/teff_catalog_2027_test"].includes(url.pathname) ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hash ||
    [...url.searchParams].some(([key, value]) =>
      !((key === "schema" && value === "public") || (key === "sslmode" && value === "disable")))) {
  throw new Error("Expected the approved local test database configuration.");
}
url.pathname = "/teff_catalog_2027_test";
url.search = "";
const connection = url.href;
const port = "3103";

const env = {
  ...process.env,
  DATABASE_URL: connection,
  TEST_DATABASE_URL: connection,
  NODE_ENV: "development",
  AUTH_URL: "http://127.0.0.1:" + port,
  AUTH_TRUST_HOST: "true",
  TEFF_BOOKING_TEST: "true",
  TEFF_CATALOG_TEST: "true",
  NEXT_PUBLIC_TEFF_CATALOG_TEST: "true",
  TEFF_CASHBOX_TEST: "false",
  TEFF_PAYROLL_TEST: "false",
  TEFF_BOOKING_TEST_DISABLE_PUSH: "true",
  TEFF_GOOGLE_CALENDAR_QUEUE_ENABLED: "false",
  TEFF_GOOGLE_CALENDAR_SYNC_ENABLED: "false",
  TEFF_WHATSAPP_QUEUE_ENABLED: "false",
  TEFF_GOOGLE_REVIEWS_SYNC_ENABLED: "false",
  TEFF_LOYALTY_AUTH_ENABLED: "false",
  TEFF_LOYALTY_WHATSAPP_SEND_ENABLED: "false",
  TEFF_LOYALTY_NOTIFICATION_WORKER_ENABLED: "false",
  TEFF_LOYALTY_WALLET_SYNC_ENABLED: "false",
  CUSTOMER_PHOTOS_BLOB_READ_WRITE_TOKEN: "",
  PORT: port,
};

console.log("TEFF 2027 Catalog Test — local database only");
console.log("Notifications, external calendar sync, Rewards auth and photo upload disabled.");
console.log("http://127.0.0.1:" + port + "/book");

const server = spawn(process.execPath, [
  "node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", port,
], { stdio: "inherit", env });
server.on("error", (error) => {
  console.error("Cannot start catalog preview:", error.message);
  process.exitCode = 1;
});
server.on("exit", (code) => { process.exitCode = code ?? 0; });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
