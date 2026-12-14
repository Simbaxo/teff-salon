-- Opt in per employee and Monday. Never infer transport from gross pay.
CREATE TABLE "WeeklySalaryPlan" (
    "employeeId" INTEGER NOT NULL REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "effectiveWeek" DATE NOT NULL CHECK (EXTRACT(ISODOW FROM "effectiveWeek") = 1),
    "basicSalary" INTEGER NOT NULL CHECK ("basicSalary" > 0),
    "transportAllowance" INTEGER NOT NULL CHECK ("transportAllowance" >= 0),
    PRIMARY KEY ("employeeId", "effectiveWeek")
);
ALTER TABLE "PayrollEntry"
    ADD COLUMN "transportAllowance" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "healthDeduction" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "pensionDeduction" INTEGER NOT NULL DEFAULT 0;
