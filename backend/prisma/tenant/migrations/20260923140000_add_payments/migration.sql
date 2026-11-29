-- CreateEnum
CREATE TYPE "payment_type" AS ENUM ('payment', 'refund');
CREATE TYPE "payment_method" AS ENUM ('cash', 'card', 'upi', 'bank_transfer', 'insurance', 'other');

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "treatment_plan_id" UUID,
    "type" "payment_type" NOT NULL DEFAULT 'payment',
    "method" "payment_method" NOT NULL DEFAULT 'cash',
    "amount" DECIMAL(12,2) NOT NULL,
    "notes" TEXT,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0)
);
CREATE INDEX "idx_payments_org" ON "payments"("organization_id");
CREATE INDEX "idx_payments_patient" ON "payments"("patient_id");
CREATE INDEX "idx_payments_plan" ON "payments"("treatment_plan_id");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_treatment_plan_id_fkey" FOREIGN KEY ("treatment_plan_id") REFERENCES "treatment_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------
-- ROW-LEVEL SECURITY (same defense-in-depth pattern as every other tenant
-- table — see the NOTE in the init migration).
-- ---------------------------------------------------------------------

ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payments_tenant_isolation" ON "payments"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);
