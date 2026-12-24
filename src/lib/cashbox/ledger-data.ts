import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ledgerBoundary, ledgerQuery, mergeLedgerPage } from "./ledger";

export async function loadCashboxLedger(
  cashbox: { id: number; openedAt: Date },
  query: NonNullable<ReturnType<typeof ledgerQuery>>,
) {
  const { cashOnly, cursor, dates, limit, saleId, search, type } = query;
  const take = limit + 1;
  const orderBy = [{ createdAt: "desc" as const }, { id: "desc" as const }];

  const movementWhere: Prisma.CashMovementWhereInput = {
    cashboxId: cashbox.id,
    ...dates,
    ...(type ? { type } : {}),
    AND: [
      ledgerBoundary(cursor, "movement"),
      ...(search ? [{
        OR: [
          { description: search },
          { recordedBy: { name: search } },
          { employee: { name: search } },
        ],
      }] : []),
    ],
  };

  // Exactly the same set of cash payments used by calculateCashboxBalance.
  // A mixed payment displays only its cash portion, never the whole receipt.
  const paymentWhere: Prisma.PaymentWhereInput = {
    paymentMethod: "CASH",
    createdAt: {
      ...dates.createdAt,
      gte: new Date(Math.max(
        cashbox.openedAt.getTime(),
        dates.createdAt.gte?.getTime() ?? 0,
      )),
    },
    AND: [
      ledgerBoundary(cursor, "sale"),
      ...(search ? [{
        sale: {
          OR: [
            ...(saleId ? [{ id: saleId }] : []),
            { saleAppointments: { some: { appointment: {
              OR: [{ customer: { name: search } }, { employee: { name: search } }],
            } } } },
            { lineItems: { some: {
              OR: [{ itemName: search }, { employee: { name: search } }],
            } } },
          ],
        },
      }] : []),
    ],
  };

  const [manual, payments] = await prisma.$transaction(
    async (tx) => Promise.all([
      cashOnly ? [] : tx.cashMovement.findMany({
        where: movementWhere,
        orderBy,
        take,
        select: {
          id: true,
          type: true,
          amount: true,
          description: true,
          createdAt: true,
          reversalOfId: true,
          recordedBy: { select: { name: true } },
          employee: { select: { name: true } },
          reversedBy: { select: { id: true, createdAt: true } },
        },
      }),
      type ? [] : tx.payment.findMany({
        where: paymentWhere,
        orderBy,
        take,
        select: {
          id: true,
          amount: true,
          createdAt: true,
          sale: {
            select: {
              id: true,
              saleAppointments: {
                select: { appointment: {
                  select: {
                    customer: { select: { name: true } },
                    employee: { select: { name: true } },
                  },
                } },
              },
              lineItems: { select: { employee: { select: { name: true } } } },
            },
          },
        },
      }),
    ]),
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );

  const movementRows = manual.map((m) => ({
    ...m,
    source: "movement" as const,
  }));
  const saleRows = payments.map((p) => {
    const customers = [...new Set(p.sale.saleAppointments.map(
      ({ appointment }) => appointment.customer.name,
    ))];
    const assigned = p.sale.lineItems.flatMap(
      ({ employee }) => employee ? [employee.name] : [],
    );
    const technicians = [...new Set([
      ...assigned,
      ...(p.sale.lineItems.length === 0 || p.sale.lineItems.some(i => !i.employee)
        ? p.sale.saleAppointments.map(({ appointment }) => appointment.employee.name)
        : []),
    ])];
    return {
      id: p.id,
      saleId: p.sale.id,
      source: "sale" as const,
      type: "CASH_SALE" as const,
      amount: p.amount,
      createdAt: p.createdAt,
      description: [...customers, ...technicians].join(" · ") || null,
      recordedBy: null,
      employee: null,
      reversalOfId: null,
      reversedBy: null,
    };
  });
  return mergeLedgerPage<(typeof movementRows)[number] | (typeof saleRows)[number]>(
    [...movementRows, ...saleRows],
    limit,
  );
}
