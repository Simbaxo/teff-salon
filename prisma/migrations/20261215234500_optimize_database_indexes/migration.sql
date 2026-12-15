BEGIN;

CREATE INDEX "EmployeeScheduleBlock_date_idx"
ON "EmployeeScheduleBlock"("date");

CREATE INDEX "Appointment_date_idx"
ON "Appointment"("date");

CREATE INDEX "Appointment_employeeId_date_idx"
ON "Appointment"("employeeId", "date");

CREATE INDEX "Appointment_bookingId_idx"
ON "Appointment"("bookingId");

CREATE INDEX "Appointment_customerId_status_idx"
ON "Appointment"("customerId", "status");

CREATE INDEX "Sale_createdAt_idx"
ON "Sale"("createdAt");

COMMIT;
