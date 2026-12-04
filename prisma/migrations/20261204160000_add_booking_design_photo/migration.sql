ALTER TABLE "Booking" ADD COLUMN "designPhotoPath" TEXT;

CREATE UNIQUE INDEX "Booking_designPhotoPath_key" ON "Booking"("designPhotoPath");
