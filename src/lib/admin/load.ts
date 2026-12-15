import { prisma } from "@/lib/prisma";
import { addTeffDays, getTeffDayStart } from "../datetime";
import {
  december,
  progress,
  type Plan,
  type Facts,
} from "../receptionist/goals";
import { summary, type selection } from "./summary";
export async function load(
  today: string,
  { current, previous }: ReturnType<typeof selection>,
) {
  const end = addTeffDays(current.to, 1),
    month = today.slice(0, 7);
  const [sales, expenses, weeks, requests, pending, record] = await Promise.all(
    [
      prisma.sale.findMany({
        where: {
          createdAt: {
            gte: getTeffDayStart(previous.from),
            lt: getTeffDayStart(end),
          },
        },
        select: {
          createdAt: true,
          finalTotal: true,
          discountTotal: true,
          commissions: { select: { commissionAmount: true } },
          payments: {
            select: { paymentMethod: true, amount: true, processingFee: true },
          },
          tips: { select: { amount: true, paymentMethod: true } },
          saleAppointments: {
            select: { appointment: { select: { customerId: true } } },
          },
        },
      }),
      prisma.expense.findMany({
        where: {
          expenseDate: { gte: new Date(previous.from), lt: new Date(end) },
          reviewStatus: "APPROVED",
        },
        select: { amount: true, expenseDate: true },
      }),
      prisma.payrollPeriod.findMany({
        where: {
          startDate: {
            gte: new Date(addTeffDays(previous.from, -6)),
            lt: new Date(end),
          },
        },
        select: {
          status: true,
          startDate: true,
          entries: {
            select: { salaryTotal: true, bonusesTotal: true, status: true },
          },
        },
      }),
      prisma.appointment.count({
        where: { date: new Date(today), status: "REQUESTED" },
      }),
      prisma.expense.count({ where: { reviewStatus: "PENDING_REVIEW" } }),
      prisma.teamGoalMonth.findUnique({
        where: { month },
        select: { plan: true, result: true },
      }),
    ],
  );
  const plan = record
    ? (record.plan as Plan)
    : month === "2026-12"
      ? december()
      : null;
  const data = { sales, weeks, expenses };
  let goal = null;
  if (plan) {
    const salesTotal = record?.result
      ? (record.result as Facts).sales
      : ((
          await prisma.sale.aggregate({
            where: {
              createdAt: {
                gte: getTeffDayStart(plan.start),
                lt: getTeffDayStart(addTeffDays(plan.end, 1)),
              },
            },
            _sum: { finalTotal: true },
          })
        )._sum.finalTotal ?? 0);
    const { rows, projected, remaining } = progress(
      plan,
      {
        sales: salesTotal,
        count: 0,
        stars: 0,
        reviews: 0,
        five: 0,
        members: 0,
      },
      today,
    );
    const target = rows.find((r) => r.kind === "sales");
    if (target)
      goal = {
        target: target.target,
        value: target.value,
        percent: target.percent,
        left: target.left,
        daily: target.daily,
        remaining,
        projected: target.manual ? null : projected,
        approved: !!record?.result,
      };
  }
  return {
    now: summary(current, data),
    prior: summary(previous, data),
    requests,
    pending,
    goal,
  };
}
