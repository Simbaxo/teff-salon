import "dotenv/config";
import pg from "pg";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { services, addons } from "./data/catalog-2027.mjs";
import { links } from "./data/catalog-2027-test-links.mjs";

const SOURCE_DB = "teff_rewards_history_test";
const TARGET_DB = "teff_catalog_2027_test";
const { Client } = pg;

function configuration() {
  const source = new URL(process.env.TEST_DATABASE_URL || "");
  if (source.hostname !== "127.0.0.1" ||
      !["/" + SOURCE_DB, "/" + TARGET_DB].includes(source.pathname) ||
      !["postgres:", "postgresql:"].includes(source.protocol) ||
      source.hash ||
      [...source.searchParams].some(([key, value]) =>
        !((key === "schema" && value === "public") || (key === "sslmode" && value === "disable")))) {
    throw new Error("Expected the approved local PostgreSQL test database URL.");
  }
  source.search = "";
  source.pathname = "/" + SOURCE_DB;
  const target = new URL(source);
  target.pathname = "/" + TARGET_DB;
  const maintenance = new URL(source);
  maintenance.pathname = "/postgres";
  return { source, target, maintenance };
}

function run(command, args, options) {
  const result = spawnSync(command, args, options);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + " failed (exit " + result.status + ").");
  return result.stdout;
}

function localPgEnv(url) {
  // Explicit connection settings; never send credentials to stdout.
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    LANG: process.env.LANG,
    PGHOST: "127.0.0.1",
    PGPORT: url.port || "5432",
    ...(url.username ? { PGUSER: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { PGPASSWORD: decodeURIComponent(url.password) } : {}),
    PGDATABASE: url.pathname.slice(1),
    PGSSLMODE: "disable",
  };
}

async function seed(url) {
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    await client.query("BEGIN");
    const insert = async (table, row) => {
      const fields = Object.keys(row);
      const columns = fields.map((f) => '"' + f + '"').join(", ");
      const placeholders = fields.map((_, i) => "$" + (i + 1)).join(", ");
      return (await client.query('INSERT INTO "' + table + '" (' + columns + ') VALUES (' +
        placeholders + ') RETURNING id', Object.values(row))).rows[0].id;
    };
    for (const entry of services) await insert("Service", entry.before);
    for (const entry of addons) await insert("Addon", entry.before);
    for (const table of ["Service", "Addon"]) {
      await client.query('SELECT setval(pg_get_serial_sequence($1, $2), (SELECT max(id) FROM "' +
        table + '"), true)', ['"' + table + '"', "id"]);
    }
    const employees = new Map();
    const names = [...new Set(links.flatMap((l) => l.technicians))];
    for (const name of names) {
      employees.set(name, await insert("Employee", { name, active: true, isBookable: true }));
    }
    for (const link of links) {
      for (const name of link.technicians) {
        await client.query('INSERT INTO "EmployeeService" ("employeeId","serviceId") VALUES ($1,$2)',
          [employees.get(name), link.id]);
      }
      for (const addonId of link.addons) {
        await client.query('INSERT INTO "ServiceAddon" ("serviceId","addonId") VALUES ($1,$2)',
          [link.id, addonId]);
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

async function prepare(cfg) {
  // Read schema only, not customer, transaction, Rewards, or appointment records.
  const schema = run("pg_dump", ["--schema-only", "--no-owner", "--no-privileges", "--no-password"], {
    env: localPgEnv(cfg.source), maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"],
  });
  const admin = new Client({ connectionString: cfg.maintenance.href });
  await admin.connect();
  try {
    const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [TARGET_DB]);
    if (exists.rowCount) throw new Error("Dedicated catalog database already exists. Use --preview; it was not overwritten.");
    await admin.query('CREATE DATABASE "' + TARGET_DB + '"');
  } finally {
    await admin.end();
  }
  run("psql", ["-X", "--no-password", "--single-transaction", "-v", "ON_ERROR_STOP=1", "--quiet"], {
    env: localPgEnv(cfg.target), input: schema, encoding: "utf8", stdio: ["pipe", "ignore", "inherit"],
  });
  await seed(cfg.target);
  console.log("Created isolated local catalog database: " + TARGET_DB);
  console.log("Seeded audited services, add-ons and bookable technician assignments only.");
}

function catalog(cfg, mode) {
  run(process.execPath, [fileURLToPath(new URL("./update-catalog-2027.mjs", import.meta.url)), mode], {
    env: { ...process.env, TEST_DATABASE_URL: cfg.target.href, DATABASE_URL: cfg.target.href },
    stdio: "inherit",
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !["--prepare", "--preview", "--apply"].includes(args[0])) {
    throw new Error("Choose exactly one: --prepare, --preview, --apply");
  }
  const cfg = configuration();
  if (args[0] === "--prepare") await prepare(cfg);
  catalog(cfg, args[0] === "--apply" ? "--apply-test" : "--preview-test");
}

main().catch((error) => {
  console.error("STOP:", error.message);
  process.exitCode = 1;
});
