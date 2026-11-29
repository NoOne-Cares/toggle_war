-- AlterTable
ALTER TABLE "treatment_plan_items" ADD COLUMN "completed_at" TIMESTAMPTZ(3);

-- Backfill: items already completed before this column existed get their
-- last-modified time as an approximation of when they were completed.
UPDATE "treatment_plan_items" SET "completed_at" = "updated_at" WHERE "status" = 'completed';

-- CreateIndex
CREATE INDEX "idx_patients_org_created_at" ON "patients"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_appt_org_starts_at" ON "appointments"("organization_id", "starts_at");

-- CreateIndex
CREATE INDEX "idx_treatment_plans_org_created_at" ON "treatment_plans"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_plan_items_org_completed_at" ON "treatment_plan_items"("organization_id", "completed_at");

-- CreateIndex
CREATE INDEX "idx_payments_org_recorded_at" ON "payments"("organization_id", "recorded_at");

-- CreateIndex
CREATE INDEX "idx_lab_cases_org_created_at" ON "lab_cases"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_lab_payments_org_paid_at" ON "lab_payments"("organization_id", "paid_at");
