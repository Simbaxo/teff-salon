
type FixedWeeklySalaryInput = {
    compensationType: "COMMISSION" | "FIXED_WEEKLY";
    weeklySalary: number;
    salaryStartDate: Date | null;
    weekStart: Date;
};

// Payroll weekStart is a UTC-midnight calendar date.
// salaryStartDate represents a Colombia-local calendar date.
export function getFixedWeeklySalary(
    input: FixedWeeklySalaryInput
): number {
    if (
        input.compensationType !== "FIXED_WEEKLY" ||
        input.salaryStartDate === null
    ) {
        return 0;
    }

    const weekDate = input.weekStart
        .toISOString()
        .slice(0, 10);

    const salaryDate = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Bogota",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(input.salaryStartDate);

    return weekDate >= salaryDate
        ? input.weeklySalary
        : 0;
}

// Use the latest plan in force at the start of the payroll week.
export function salarySelection(weekStart: Date) {
    return {
        compensationType: true,
        weeklySalary: true,
        salaryStartDate: true,
        weeklySalaryPlans: {
            where: { effectiveWeek: { lte: weekStart } },
            orderBy: { effectiveWeek: "desc" },
            take: 1,
            select: { basicSalary: true, transportAllowance: true },
        },
    } as const;
}

type SalaryEmployee = Omit<FixedWeeklySalaryInput, "weekStart"> & {
    weeklySalaryPlans: { basicSalary: number; transportAllowance: number }[];
};

export function weeklySalaryDetails(employee: SalaryEmployee, weekStart: Date) {
    const salaryTotal = getFixedWeeklySalary({ ...employee, weekStart });
    const plan = employee.weeklySalaryPlans[0];
    if (!salaryTotal || !plan) return { salaryTotal };

    const contribution = employeeContribution(plan.basicSalary);
    return {
        salaryTotal: plan.basicSalary + plan.transportAllowance,
        transportAllowance: plan.transportAllowance,
        healthDeduction: contribution,
        pensionDeduction: contribution,
    };
}

// Round each employee contribution separately to the nearest peso.
export function employeeContribution(basicSalary: number) {
    return Math.round((basicSalary * 4) / 100);
}
