import "dotenv/config";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Session } from "next-auth";

// Do not import the Prisma singleton until after this local-only guard.
const source = new URL(process.env.TEST_DATABASE_URL ?? "");
assert.ok(["postgresql:", "postgres:"].includes(source.protocol));
assert.equal(source.hostname, "127.0.0.1");
assert.equal(source.port, "5433");
assert.equal(source.username, "teff_local");
assert.ok(["/teff_rewards_history_test", "/teff_catalog_2027_test"].includes(source.pathname));
assert.equal(source.hash, "");
assert.ok([...source.searchParams].every(([key, value]) =>
  (key === "schema" && value === "public") || (key === "sslmode" && value === "disable")));
source.pathname = "/teff_catalog_2027_test";
source.search = "?sslmode=disable";
Object.assign(process.env, {
  DATABASE_URL: source.href,
  TEST_DATABASE_URL: source.href,
  NODE_ENV: "development",
  TEFF_CATALOG_TEST: "true",
  TEFF_LOYALTY_CHECKOUT_ENABLED: "true",
  TEFF_ATTRIBUTED_CHECKOUT_ENABLED: "false",
  TEFF_ATTRIBUTED_CHECKOUT_TEST: "false",
  TEFF_GOOGLE_CALENDAR_QUEUE_ENABLED: "false",
  TEFF_GOOGLE_CALENDAR_SYNC_ENABLED: "false",
  TEFF_GOOGLE_REVIEWS_SYNC_ENABLED: "false",
  TEFF_WHATSAPP_QUEUE_ENABLED: "false",
  TEFF_LOYALTY_WHATSAPP_SEND_ENABLED: "false",
  TEFF_LOYALTY_NOTIFICATION_WORKER_ENABLED: "false",
  TEFF_LOYALTY_APPLE_WALLET_ENABLED: "false",
  TEFF_LOYALTY_GOOGLE_WALLET_ENABLED: "false",
  TEFF_LOYALTY_WALLET_SYNC_ENABLED: "false",
});

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const { completeCustomerCheckout } = await import("../src/lib/checkout/complete-customer-checkout");
  const { getTeffToday } = await import("../src/lib/datetime");
  try {
    const identity = await prisma.$queryRaw<{ database: string }[]> `SELECT current_database() AS database`;
    assert.equal(identity[0]?.database, "teff_catalog_2027_test");
    const activeCount = await prisma.service.count({ where: { active: true } });
    assert.equal(activeCount, 54, "Apply the audited 2027 catalog first.");
    console.log("Database: isolated catalog test. Synthetic data only; Neon is not used.");
    const marker = "catalog-checkout-" + randomUUID();
    const date = new Date(getTeffToday() + "T00:00:00.000Z");
    const acceptedAt = new Date(Date.now() - 86400000);
    const program = await prisma.loyaltyProgram.upsert({
      where: { id: 1 },
      update: {},
      create: {
        id: 1, status: "ACTIVE", launchedAt: acceptedAt,
        digitalNotificationsEnabled: false, whatsappNotificationsEnabled: false,
      }
    });
    assert.equal(program.status, "ACTIVE");
    assert.equal(program.digitalNotificationsEnabled, false);
    assert.equal(program.whatsappNotificationsEnabled, false);
    const password = randomUUID();
    const staff = await prisma.user.create({
      data: { name: marker, email: marker + "@example.invalid",
        passwordHash: await bcrypt.hash(password, 12), role: "OWNER", active: true },
    });
    const session: Session = {
      user: { id: String(staff.id), role: "OWNER", employeeId: null, name: staff.name, email: staff.email },
      expires: new Date(Date.now() + 3600000).toISOString(),
    };
    const technicians = await prisma.employee.findMany({ where: { name: { in: ["Rocelys", "Dani"] }, active: true } });
    const nailTech = technicians.find((e) => e.name === "Rocelys");
    const lashTech = technicians.find((e) => e.name === "Dani");
    assert.ok(nailTech && lashTech);
    const service = await prisma.service.findUniqueOrThrow({ where: { id: 1 } });
    const lash = await prisma.service.findUniqueOrThrow({ where: { id: 19 } });
    const ownLash = await prisma.service.findFirstOrThrow({where:{ nameEs:"Retiro de Pestañas TEFF", active:true }});
    const externalLash = await prisma.service.findFirstOrThrow({where:{ nameEs:"Retiro de Pestañas de Otro Salón", active:true }});
    assert.equal(service.nameEs, "Manicure Semi");
    assert.equal(service.price, 60000);

    async function makeVisit(name: string, member: boolean, parentId: number, removal: { type: "ADDON" | "SERVICE"; id: number; price: number }, employeeId: number) {
      let phone: string | null = null;
      if (member) {
        for (let i = 0; i < 100; i++) {
          const candidate = "+120255501" + String(randomInt(0,100)).padStart(2,"0");
          if (!await prisma.customer.findUnique({ where: { phone: candidate } })) {
            phone = candidate;
            break;
          }
        }
        assert.ok(phone, "No unused synthetic phone available.");
      }
      const customer = await prisma.customer.create({
        data: { name: "CATALOG TEST — " + name + " — " + marker.slice(-8), phone, noOutreach: true },
      });
      if (member) await prisma.loyaltyMember.create({
        data: {
          customerId: customer.id, status: "ACTIVE", verifiedPhone: phone!,
          phoneVerifiedAt: acceptedAt, enrolledAt: acceptedAt,
          termsAcceptedAt: acceptedAt, termsVersion: "catalog-local-test",
          privacyPolicyAcceptedAt: acceptedAt, privacyPolicyVersion: "catalog-local-test",
          whatsappConsent: false,
        },
      });
      const parent = await prisma.service.findUniqueOrThrow({ where: { id: parentId } });
      const child = removal.type === "SERVICE"
        ? await prisma.service.findUniqueOrThrow({ where: { id: removal.id } })
        : await prisma.addon.findUniqueOrThrow({ where: { id: removal.id } });
      assert.equal(child.price, removal.price);
      if (removal.type === "ADDON") {
        assert.ok(await prisma.serviceAddon.findUnique({where:{serviceId_addonId:{serviceId:parentId,addonId:removal.id}}}));
      }
      const appointment = await prisma.appointment.create({
        data: {
          customerId: customer.id, employeeId, date, startTime:"10:00",
          duration: parent.estimatedDuration + child.estimatedDuration, status:"IN_PROGRESS",
          notes: marker,
          appointmentServices: { create: [
            {serviceId:parentId, bookedPrice:parent.price, bookedDuration:parent.estimatedDuration},
            ...(removal.type === "SERVICE" ? [{serviceId:removal.id,bookedPrice:child.price,bookedDuration:child.estimatedDuration}] : []),
          ] },
          ...(removal.type === "ADDON" ? {appointmentAddons:{create:{addonId:removal.id,bookedPrice:child.price,bookedDuration:child.estimatedDuration}}} : {}),
        },
        include:{appointmentAddons:true},
      });
      const instance = removal.type === "ADDON" ? "booked-" + appointment.appointmentAddons[0].id : undefined;
      const lineKey = removal.type === "ADDON" ? "addon:" + instance : "service:" + removal.id;
      return { appointment, customer, parent, removal, instance, lineKey };
    }

    type Visit = Awaited<ReturnType<typeof makeVisit>>;
    async function submit(visit: Visit, price: number, origin?: "TEFF" | "EXTERNAL") {
      const { appointment, parent, removal, instance, lineKey } = visit;
      const servicePrices = [{serviceId:parent.id,price:parent.price},
        ...(removal.type === "SERVICE" ? [{serviceId:removal.id,price}] : [])];
      const addonPrices = removal.type === "ADDON" ? [{addonId:removal.id,instanceId:instance,price}] : [];
      const response = await completeCustomerCheckout(async () => ({
        appointmentId:appointment.id,appointmentIds:[appointment.id],
        serviceIds: servicePrices.map((p)=>p.serviceId),servicePrices,
        addonIds:addonPrices.map((p)=>p.addonId),addonPrices,
        discountTotal:0, payments:[{paymentMethod:"CASH", amount:parent.price+price}], tips:[],
        complimentaryRemovalClaims: origin ? [{lineKey,parentServiceId:parent.id,origin}] : [],
      }),session);
      return { status:response.status, body:await response.json() };
    }
    async function rejected(visit: Visit, origin: "TEFF" | "EXTERNAL") {
      const result = await submit(visit,0,origin);
      assert.equal(result.status,400,JSON.stringify(result.body));
      assert.equal(result.body.conflictType,"COMPLIMENTARY_REMOVAL_INVALID",JSON.stringify(result.body));
      assert.equal(await prisma.saleAppointment.count({where:{appointmentId:visit.appointment.id}}),0);
      assert.equal((await prisma.appointment.findUniqueOrThrow({where:{id:visit.appointment.id}})).status,"IN_PROGRESS");
    }
    async function completed(visit: Visit, price: number, label: string, origin?: "TEFF" | "EXTERNAL", stamp = false) {
      const result = await submit(visit,price,origin);
      assert.equal(result.status,201,JSON.stringify(result.body));
      assert.equal(result.body.finalTotal,visit.parent.price+price);
      assert.equal(result.body.commissionAmount,(visit.parent.price+price)/2);
      const sale = await prisma.sale.findUniqueOrThrow({
        where:{id:result.body.saleId},
        include:{lineItems:true,commissions:true,loyaltyStamps:true, payments:true}
      });
      assert.equal(sale.finalTotal,visit.parent.price+price);
      assert.equal(sale.discountTotal,0);
      assert.equal(sale.commissions.reduce((sum,x)=>sum+x.commissionAmount,0),(visit.parent.price+price)/2);
      assert.equal(sale.payments.reduce((sum,x)=>sum+x.amount,0),sale.finalTotal);
      const line = sale.lineItems.find((item)=>item.itemType===visit.removal.type && item.itemId===visit.removal.id);
      assert.ok(line);
      assert.equal(line.unitPrice,price);
      if (origin) assert.ok(line.itemName.includes(origin==="TEFF" ? "Cortesía TEFF" : "Cortesía Rewards"));
      if (stamp) assert.equal(sale.loyaltyStamps.length,1);
      console.log("PASS:",label,"— total",sale.finalTotal,"commission",result.body.commissionAmount);
    }
    const gel = {type:"ADDON" as const,id:10,price:10000};
    const ext = {type:"ADDON" as const,id:11,price:20000};
    await completed(await makeVisit("TEFF gel",false,service.id,gel,nailTech.id),0,"TEFF gel complimentary","TEFF");
    const guest = await makeVisit("external guest",false,service.id,gel,nailTech.id);
    await rejected(guest,"EXTERNAL");
    await completed(guest,10000,"External gel non-member charged after rejected free attempt");
    await completed(await makeVisit("external member",true,service.id,gel,nailTech.id),0,"External gel Rewards courtesy + qualifying stamp","EXTERNAL",true);
    const externalExtension = await makeVisit("external extension",true,service.id,ext,nailTech.id);
    await rejected(externalExtension,"EXTERNAL");
    await completed(externalExtension,20000,"External extensions still charged",undefined,true);
    await completed(await makeVisit("TEFF lashes",false,lash.id,{type:"SERVICE",id:ownLash.id,price:20000},lashTech.id),0,"TEFF lash removal with new set","TEFF");
    const nonmemberLash = await makeVisit("external lashes guest",false,lash.id,{type:"SERVICE",id:externalLash.id,price:30000},lashTech.id);
    await rejected(nonmemberLash,"EXTERNAL");
    await completed(nonmemberLash,30000,"External lashes non-member charged");
    await completed(await makeVisit("external lashes member",true,lash.id,{type:"SERVICE",id:externalLash.id,price:30000},lashTech.id),0,"External lashes Rewards courtesy","EXTERNAL",true);
    const manual = await makeVisit("manual UI — Rewards external gel",true,service.id,gel,nailTech.id);
    console.log("\nPASS: All 7 test sales verified; rejected requests created no sales.");
    console.log("Synthetic checkout available for visual review (local only):");
    console.log("Login:",staff.email);
    console.log("Local test password:",password);
    console.log("Checkout: http://127.0.0.1:3103/staff/checkout/"+manual.appointment.id);
    console.log("All records remain confined to the dedicated test database; no customer communications.");
  } finally { await prisma.$disconnect(); }
}

main().catch((error) => { console.error("STOP:",error); process.exitCode=1; });
