import assert from "node:assert/strict";
import test from "node:test";
import { weeklySalaryDetails, employeeContribution } from "../src/lib/payroll/fixed-weekly-salary";
import { calculatePayrollDraftSummary } from "../src/lib/payroll/draft-summary";

const week = new Date("2026-12-14T00:00:00Z");
const employee = {
    compensationType: "FIXED_WEEKLY" as const,
    weeklySalary: 466667,
    salaryStartDate: new Date("2026-12-14T05:00:00Z"),
    weeklySalaryPlans: [{ basicSalary: 408545, transportAllowance: 58122 }],
};
const draft = {
    employeeId: 1, payrollEntryId: null, commissions: [], tips: [],
    adjustments: [], historicalPayments: [],
};

test("transport is included once and contributions round independently", () => {
    const salary = weeklySalaryDetails(employee, week);
    assert.deepEqual(salary, {
        salaryTotal: 466667, transportAllowance: 58122,
        healthDeduction: 16342, pensionDeduction: 16342,
    });
    assert.equal(employeeContribution(100012), 4000);
    assert.equal(employeeContribution(100013), 4001);
    const statement = calculatePayrollDraftSummary({ ...draft, ...salary });
    assert.equal(statement.netPay, 433983);
    assert.equal(statement.remainingBalance, 433983);
    assert.equal(statement.otherDeductions, 0);
});

test("bonuses and manual adjustments remain separate from automatic deductions", () => {
    const statement = calculatePayrollDraftSummary({
        ...draft, ...weeklySalaryDetails(employee, week),
        adjustments: [{ type: "BONUS", amount: 10000 }, { type: "OTHER_DEDUCTION", amount: 3000 }],
        historicalPayments: [{ amount: 20000 }],
    });
    assert.equal(statement.otherDeductions, 3000);
    assert.equal(statement.netPay, 440983);
    assert.equal(statement.remainingBalance, 420983);
});

test("commission, earlier weeks and legacy salaries do not opt in", () => {
    assert.deepEqual(weeklySalaryDetails({ ...employee, compensationType: "COMMISSION" }, week), { salaryTotal: 0 });
    assert.deepEqual(weeklySalaryDetails(employee, new Date("2026-12-07T00:00:00Z")), { salaryTotal: 0 });
    assert.deepEqual(weeklySalaryDetails({ ...employee, weeklySalaryPlans: [] }, week), { salaryTotal: 466667 });
});
