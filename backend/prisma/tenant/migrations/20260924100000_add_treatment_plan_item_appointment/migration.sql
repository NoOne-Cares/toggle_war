-- AlterTable
ALTER TABLE "treatment_plan_items" ADD COLUMN "appointment_id" UUID;

CREATE INDEX "idx_plan_items_appointment" ON "treatment_plan_items"("appointment_id");

-- AddForeignKey
ALTER TABLE "treatment_plan_items" ADD CONSTRAINT "treatment_plan_items_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
