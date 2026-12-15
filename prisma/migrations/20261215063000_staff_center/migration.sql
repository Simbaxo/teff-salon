-- CreateTable
CREATE TABLE "EmployeeRecord" (
    "employeeId" INTEGER NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "contact" TEXT NOT NULL,
    "emergencyPhone" TEXT NOT NULL,
    "contract" TEXT NOT NULL,
    "started" DATE,
    "ended" DATE,
    "notes" TEXT NOT NULL,
    "checklist" TEXT[],
    "vacationDays" INTEGER NOT NULL,
    "loanBalance" INTEGER,
    "uniformBalance" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeRecord_pkey" PRIMARY KEY ("employeeId")
);

-- CreateTable
CREATE TABLE "StaffFile" (
    "id" TEXT NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "expires" DATE,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffLeave" (
    "id" TEXT NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "start" DATE NOT NULL,
    "end" DATE NOT NULL,
    "days" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffLeave_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionPlan" (
    "employeeId" INTEGER NOT NULL,
    "effectiveWeek" DATE NOT NULL,
    "rate" INTEGER NOT NULL,

    CONSTRAINT "CommissionPlan_pkey" PRIMARY KEY ("employeeId","effectiveWeek")
);

-- CreateTable
CREATE TABLE "StaffEvent" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StaffFile_path_key" ON "StaffFile"("path");

-- CreateIndex
CREATE INDEX "StaffFile_employeeId_archived_idx" ON "StaffFile"("employeeId", "archived");

-- CreateIndex
CREATE INDEX "StaffFile_expires_idx" ON "StaffFile"("expires");

-- CreateIndex
CREATE INDEX "StaffLeave_employeeId_start_idx" ON "StaffLeave"("employeeId", "start");

-- CreateIndex
CREATE INDEX "StaffEvent_employeeId_createdAt_idx" ON "StaffEvent"("employeeId", "createdAt");

-- AddForeignKey
ALTER TABLE "EmployeeRecord" ADD CONSTRAINT "EmployeeRecord_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffFile" ADD CONSTRAINT "StaffFile_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffLeave" ADD CONSTRAINT "StaffLeave_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionPlan" ADD CONSTRAINT "CommissionPlan_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffEvent" ADD CONSTRAINT "StaffEvent_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PushSubscription" ADD COLUMN "staffReminderDay" TEXT;
