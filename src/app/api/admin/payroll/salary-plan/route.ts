import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getTeffToday, addTeffDays } from "@/lib/datetime";
import { lockPayrollWeek } from "@/lib/payroll/period-lock";
import { validatePayrollWeek } from "@/lib/payroll/review-validation";
import {
  employeeContribution,
  salarySelection,
  weeklySalaryDetails,
} from "@/lib/payroll/fixed-weekly-salary";

export async function POST(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "OWNER") {
    return Response.json(
      { error: "Acceso restringido." },
      { status: session?.user ? 403 : 401 },
    );
  }
  const body = await request.json().catch(() => null);
  const start = validatePayrollWeek(body?.week);
  const today = getTeffToday();
  const { employeeId, basicSalary, transportAllowance } = body ?? {};
  if (
    !start ||
    body.confirm !== true ||
    body.week > today ||
    addTeffDays(body.week, 7) <= today ||
    !Number.isSafeInteger(employeeId) ||
    employeeId < 1 ||
    employeeId > 2147483647 ||
    !Number.isSafeInteger(basicSalary) ||
    employeeContribution(basicSalary) <= 0 ||
    !Number.isSafeInteger(transportAllowance) ||
    transportAllowance < 0 ||
    basicSalary + transportAllowance > 2147483647
  ) {
    return Response.json(
      { error: "Revisa los valores y selecciona la semana actual." },
      { status: 400 },
    );
  }

  try {
    const saved = await prisma.$transaction(async (tx) => {
      await lockPayrollWeek(tx, start);
      const employee = await tx.employee.findUnique({
        where: { id: employeeId },
        select: { active: true, ...salarySelection(start) },
      });
      if (
        !employee?.active ||
        employee.compensationType !== "FIXED_WEEKLY" ||
        employee.weeklySalaryPlans.length ||
        weeklySalaryDetails(employee, start).salaryTotal !==
          basicSalary + transportAllowance
      )
        return false;

      // Do not add automatic deductions over an existing manual deduction.
      const period = await tx.payrollPeriod.findUnique({
        where: { startDate: start },
        select: {
          status: true,
          entries: {
            where: { employeeId },
            select: {
              status: true,
              adjustments: {
                where: { type: "OTHER_DEDUCTION" },
                select: { id: true },
              },
            },
          },
        },
      });
      if (
        period &&
        (period.status !== "DRAFT" ||
          period.entries.some(
            (entry) => entry.status !== "DRAFT" || entry.adjustments.length > 0,
          ))
      )
        return false;

      await tx.weeklySalaryPlan.create({
        data: {
          employeeId,
          effectiveWeek: start,
          basicSalary,
          transportAllowance,
        },
      });
      return true;
    });
    if (!saved)
      return Response.json(
        {
          error:
            "Revisa el salario, el estado de la semana y las deducciones existentes antes de activar los aportes.",
        },
        { status: 409 },
      );
    return Response.json({ saved }, { status: 201 });
  } catch (error) {
    console.error("Salary plan activation failed", error);
    return Response.json(
      { error: "No se pudieron activar los aportes." },
      { status: 500 },
    );
  }
}
