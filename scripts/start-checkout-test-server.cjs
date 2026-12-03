const { spawn } = require("node:child_process");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");

// Preserve explicitly supplied local environment variables.
dotenv.config({
  path: path.resolve(process.cwd(), ".env"),
  quiet: true,
});

const databaseUrl = process.env.DATABASE_URL;
const fixturePath = process.argv[2];

if (!databaseUrl || !process.env.AUTH_SECRET) {
  throw new Error("STOP: Missing local test-server configuration.");
}

// Never allow this launcher to connect to Neon.
const url = new URL(databaseUrl);

if (
  !["postgresql:", "postgres:"].includes(url.protocol) ||
  url.hostname !== "127.0.0.1" ||
  url.port !== "5433" ||
  url.pathname !== "/teff_rewards_history_test" ||
  url.username !== "teff_local"
) {
  throw new Error("STOP: Unsafe checkout test database.");
}

if (!fixturePath) {
  throw new Error("STOP: Provide a checkout fixture manifest path.");
}

const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));

const isPositiveId = (id) => Number.isSafeInteger(id) && id > 0;

// Authorize only the designated test owner and reservation.
if (
  !/^teff-checkout-[0-9a-f-]{36}$/.test(fixture.marker) ||
  !isPositiveId(fixture.ownerId) ||
  !isPositiveId(fixture.customerId) ||
  !isPositiveId(fixture.bookingId) ||
  !Array.isArray(fixture.appointmentIds) ||
  fixture.appointmentIds.length !== 2 ||
  new Set(fixture.appointmentIds).size !== 2 ||
  !fixture.appointmentIds.every(isPositiveId)
) {
  throw new Error("STOP: Invalid checkout test fixture.");
}

const env = {
  ...process.env,

  // Force both database connections to remain local.
  DATABASE_URL: databaseUrl,
  TEST_DATABASE_URL: databaseUrl,

  NODE_ENV: "development",
  TEFF_PAYROLL_TEST: "true",

  // Enable attributed checkout only for this fixture.
  TEFF_ATTRIBUTED_CHECKOUT_ENABLED: "false",
  TEFF_ATTRIBUTED_CHECKOUT_TEST: "true",
  TEFF_CHECKOUT_TEST_OWNER_ID: String(fixture.ownerId),
  TEFF_CHECKOUT_TEST_MARKER: fixture.marker,
  TEFF_CHECKOUT_TEST_CUSTOMER_ID: String(fixture.customerId),
  TEFF_CHECKOUT_TEST_BOOKING_ID: String(fixture.bookingId),
  TEFF_CHECKOUT_TEST_APPOINTMENT_IDS: fixture.appointmentIds.join(","),

  // Disable external integrations during local testing.
  TEFF_GOOGLE_CALENDAR_QUEUE_ENABLED: "false",
  TEFF_GOOGLE_CALENDAR_SYNC_ENABLED: "false",
  TEFF_GOOGLE_REVIEWS_SYNC_ENABLED: "false",

  TEFF_WHATSAPP_QUEUE_ENABLED: "false",
  TEFF_WHATSAPP_SENDING_ENABLED: "false",
  TEFF_BOOKING_TEST_DISABLE_PUSH: "true",

  // Test standard attributed checkout before Rewards integration.
  TEFF_LOYALTY_AUTH_ENABLED: "false",
  TEFF_LOYALTY_CHECKOUT_ENABLED: "false",
  TEFF_LOYALTY_NOTIFICATION_WORKER_ENABLED: "false",
  TEFF_LOYALTY_REMINDERS_ENABLED: "false",

  AUTH_URL: "http://127.0.0.1:3101",
  AUTH_TRUST_HOST: "true",
  PORT: "3101",
};

console.log("========================================");
console.log("TEFF — Local Checkout Test Server");
console.log("Database:", url.host + url.pathname);
console.log("Production database: NOT USED");
console.log("Attributed checkout: ENABLED FOR FIXTURE");
console.log("External integrations: DISABLED");
console.log("Booking ID:", fixture.bookingId);
console.log("Appointments:", fixture.appointmentIds.join(", "));
console.log("URL: http://127.0.0.1:3101");
console.log("========================================");

// Keep the test server bound to localhost.
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3101",
  ],
  {
    stdio: "inherit",
    env,
  },
);

server.on("error", (error) => {
  console.error("Test server failed:", error);
  process.exitCode = 1;
});

server.on("exit", (code) => {
  process.exitCode = code ?? 1;
});

// Forward shutdown signals to Next.js.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.kill(signal));
}
