import "dotenv/config";
import pg from "pg";
import { services, addons, additions, removalAddonLinks } from "./data/catalog-2027.mjs";

const { Client } = pg;
const MODES = ["--preview-test", "--apply-test", "--preview-production", "--apply-production"];
const TEST_HOST = "ep-ancient-cherry-ax0y0y4q.c-4.us-east-2.aws.neon.tech";
const PRODUCTION_HOST = "ep-misty-bird-ax2o1u0v.c-4.us-east-2.aws.neon.tech";
const LAUNCH = Date.parse("2027-01-02T00:00:00-05:00");

const serviceFields = ["nameEs", "nameEn", "category", "price", "estimatedDuration", "requiresApproval", "active"];
const addonFields = ["nameEs", "nameEn", "price", "estimatedDuration", "active"];

function fail(message) {
  throw new Error(message);
}

export function catalogMode(args, env, now = Date.now()) {
  if (args.length !== 1 || !MODES.includes(args[0])) {
    fail("Choose exactly one mode: " + MODES.join(", "));
  }
  const mode = args[0];
  const production = mode.endsWith("-production");
  const apply = mode.startsWith("--apply");
  const key = production ? "DATABASE_URL" : "TEST_DATABASE_URL";
  const connectionString = env[key];
  if (!connectionString) fail(key + " is missing.");
  const url = new URL(connectionString);
  const host = url.hostname.replace(/-pooler(?=\.)/, "");
  const approvedProduction = host === PRODUCTION_HOST && url.pathname === "/neondb";
  const approvedNeonTest = host === TEST_HOST && url.pathname === "/neondb";
  const approvedLocalTest =
    url.hostname === "127.0.0.1" && url.pathname === "/teff_catalog_2027_test";
  if (production ? !approvedProduction : !(approvedNeonTest || approvedLocalTest)) {
    fail("Unexpected database endpoint. No changes made.");
  }
  if (production && apply && now < LAUNCH) {
    fail("Production catalog launch is locked until January 2, 2027, Colombia time.");
  }
  return { connectionString, production, apply };
}

const equal = (a, b, fields) => fields.every((f) => a[f] === b[f]);

function existingPlan(rows, specs, fields, table) {
  const known = new Set(specs.map((s) => s.before.id));
  for (const row of rows) {
    if (row.active && !known.has(row.id) && table === "Addon") {
      fail("Unexpected active addon #" + row.id + ": " + row.nameEs);
    }
  }
  return specs.map(({ before, after }) => {
    const row = rows.find((r) => r.id === before.id);
    if (!row || (!equal(row, before, fields) && !equal(row, after, fields))) {
      fail(table + " #" + before.id + " differs from audited baseline or approved target: " +
        JSON.stringify(row ?? null));
    }
    return { before: row, after, changed: !equal(row, after, fields) };
  });
}

export function planCatalog({ serviceRows, addonRows, employees, assignments, links }) {
  const servicePlan = existingPlan(serviceRows, services, serviceFields, "Service");
  const addonPlan = existingPlan(addonRows, addons, addonFields, "Addon");
  const knownIds = new Set(services.map((s) => s.before.id));
  const newPlan = additions.map(({ technicians, anchor, addonIds, ...target }) => {
    const matching = serviceRows.filter((s) =>
      s.nameEs === target.nameEs || s.nameEn === target.nameEn);
    if (matching.length > 1 || (matching[0] && (
      knownIds.has(matching[0].id) || !equal(matching[0], target, serviceFields)))) {
      fail("Ambiguous or conflicting new service: " + target.nameEs);
    }
    const id = matching[0]?.id ?? null;
    const employeeIds = technicians.map((name) => {
      const matches = employees.filter((e) => e.name === name && e.active && e.isBookable);
      if (matches.length !== 1) fail("Expected one active bookable technician: " + name);
      const employeeId = matches[0].id;
      if (!assignments.some((a) => a.employeeId === employeeId && a.serviceId === anchor)) {
        fail(name + " no longer has the expected qualification for service #" + anchor);
      }
      return employeeId;
    });
    for (const addonId of addonIds) {
      if (!addonRows.some((a) => a.id === addonId && a.active)) fail("Missing active addon #" + addonId);
    }
    if (id !== null) {
      const extra = assignments.filter((a) => a.serviceId === id && !employeeIds.includes(a.employeeId));
      if (extra.length) fail("Unexpected existing technician assignments for " + target.nameEs);
      const extraLinks = links.filter((a) => a.serviceId === id && !addonIds.includes(a.addonId));
      if (extraLinks.length) fail("Unexpected existing addon links for " + target.nameEs);
    }
    return { id, target, employeeIds, addonIds };
  });
  const allowed = new Set([...knownIds, ...newPlan.map((s) => s.id)]);
  for (const row of serviceRows) {
    if (row.active && !allowed.has(row.id)) fail("Unexpected active service #" + row.id + ": " + row.nameEs);
  }
  return { servicePlan, addonPlan, newPlan };
}

async function readCatalog(client) {
  const select = async (table) => (await client.query('SELECT * FROM "' + table + '"')).rows;
  // Do not load employee personal records or any customer, sale or appointment data.
  return {
    serviceRows: await select("Service"),
    addonRows: await select("Addon"),
    employees: (await client.query('SELECT id, name, active, "isBookable" FROM "Employee"')).rows,
    assignments: await select("EmployeeService"),
    links: await select("ServiceAddon"),
  };
}

const quoted = (fields) => fields.map((f) => '"' + f + '"').join(", ");
const values = (row, fields) => fields.map((f) => row[f]);

async function update(client, table, entry, fields) {
  if (!entry.changed) return;
  const sets = fields.map((f, i) => '"' + f + '" = $' + (i + 1)).join(", ");
  const result = await client.query('UPDATE "' + table + '" SET ' + sets +
    ' WHERE id = $' + (fields.length + 1), [...values(entry.after, fields), entry.after.id]);
  if (result.rowCount !== 1) fail("Unexpected update count for " + table + " #" + entry.after.id);
}

async function applyCatalog(client, plan) {
  for (const entry of plan.servicePlan) await update(client, "Service", entry, serviceFields);
  for (const entry of plan.addonPlan) await update(client, "Addon", entry, addonFields);
  for (const entry of plan.newPlan) {
    let id = entry.id;
    if (id === null) {
      const slots = serviceFields.map((_, i) => "$" + (i + 1)).join(", ");
      const result = await client.query('INSERT INTO "Service" (' + quoted(serviceFields) +
        ') VALUES (' + slots + ') RETURNING id', values(entry.target, serviceFields));
      id = result.rows[0].id;
    }
    for (const employeeId of entry.employeeIds) {
      await client.query('INSERT INTO "EmployeeService" ("employeeId","serviceId") VALUES ($1,$2) ON CONFLICT DO NOTHING',
        [employeeId, id]);
    }
    for (const addonId of entry.addonIds) {
      await client.query('INSERT INTO "ServiceAddon" ("serviceId","addonId") VALUES ($1,$2) ON CONFLICT DO NOTHING',
        [id, addonId]);
    }
  }
  for (const { serviceId, addonId } of removalAddonLinks) {
    await client.query('INSERT INTO "ServiceAddon" ("serviceId","addonId") VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [serviceId, addonId]);
  }
  const state = await readCatalog(client);
  if (removalAddonLinks.some((link) => !state.links.some((item) =>
    item.serviceId === link.serviceId && item.addonId === link.addonId))) fail("Removal addon links were not applied.");
  const verified = planCatalog(state);
  if (verified.servicePlan.some((s) => s.changed) || verified.addonPlan.some((a) => a.changed) ||
      verified.newPlan.some((s) => s.id === null ||
        s.employeeIds.some((id) => !state.assignments.some((a) => a.employeeId === id && a.serviceId === s.id)) ||
        s.addonIds.some((id) => !state.links.some((a) => a.addonId === id && a.serviceId === s.id)))) {
    fail("Post-update verification failed.");
  }
  if (state.serviceRows.filter((s) => s.active).length !== 54 ||
      state.addonRows.filter((a) => a.active).length !== 8) fail("Unexpected active catalog count.");
}

function printPlan(plan) {
  console.table(plan.servicePlan.filter((s) => s.changed).map(({ before, after }) => ({
    id: after.id, previous: before.nameEs, approved: after.nameEs,
    oldPrice: before.price, newPrice: after.price, minutes: after.estimatedDuration, active: after.active,
  })));
  console.table(plan.addonPlan.filter((s) => s.changed).map(({ before, after }) => ({
    id: after.id, previous: before.nameEs, approved: after.nameEs, price: after.price,
  })));
  console.table(plan.newPlan.map(({ id, target, employeeIds }) => ({
    id: id ?? "NEW", service: target.nameEs, price: target.price,
    minutes: target.estimatedDuration, technicians: employeeIds.join(", "),
  })));
}

async function main() {
  const mode = catalogMode(process.argv.slice(2), process.env);
  const client = new Client({ connectionString: mode.connectionString });
  await client.connect();
  try {
    await client.query(mode.apply ? "BEGIN ISOLATION LEVEL SERIALIZABLE" : "BEGIN READ ONLY");
    if (mode.apply) {
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query("SET LOCAL statement_timeout = '30s'");
      await client.query('LOCK TABLE "Service", "Addon", "EmployeeService", "ServiceAddon", "Employee" IN SHARE ROW EXCLUSIVE MODE');
    }
    const plan = planCatalog(await readCatalog(client));
    printPlan(plan);
    if (mode.apply) {
      await applyCatalog(client, plan);
      await client.query("COMMIT");
      console.log("Catalog committed and verified on " + (mode.production ? "PRODUCTION" : "TEST") + ".");
    } else {
      await client.query("ROLLBACK");
      console.log("READ-ONLY preview. No database changes made.");
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  main().catch((error) => {
    console.error("STOP:", error.message);
    process.exitCode = 1;
  });
}
