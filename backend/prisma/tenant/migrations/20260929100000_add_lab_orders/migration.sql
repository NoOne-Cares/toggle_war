-- CreateEnum
CREATE TYPE "lab_treatment_type" AS ENUM ('crown', 'bridge', 'veneer', 'inlay_onlay', 'post_core', 'implant_crown', 'implant_bridge', 'implant_supported', 'complete_denture', 'partial_denture', 'night_guard', 'retainer', 'aligner', 'surgical_guide', 'temporary', 'repair_reline', 'other');

-- CreateEnum
CREATE TYPE "lab_case_status" AS ENUM ('draft', 'ordered', 'sent_to_lab', 'in_progress', 'ready', 'received', 'delivered', 'cancelled');

-- CreateEnum
CREATE TYPE "lab_case_priority" AS ENUM ('normal', 'urgent', 'same_day');

-- CreateTable
CREATE TABLE "lab_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "treatment_type" "lab_treatment_type" NOT NULL,
    "name" TEXT NOT NULL,
    "base_price" DECIMAL(12,2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "contact_person" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "labs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_case_counters" (
    "organization_id" UUID NOT NULL,
    "last_value" INTEGER NOT NULL,

    CONSTRAINT "lab_case_counters_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "lab_cases" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_number" TEXT NOT NULL,
    "patient_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "treatment_plan_item_id" UUID,
    "lab_item_id" UUID NOT NULL,
    "treatment_type" "lab_treatment_type" NOT NULL,
    "tooth_numbers" TEXT[],
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "specifications" JSONB NOT NULL,
    "materials_sent" TEXT[],
    "impression_material" TEXT,
    "impression_disinfected" BOOLEAN,
    "priority" "lab_case_priority" NOT NULL DEFAULT 'normal',
    "try_in_required" BOOLEAN NOT NULL DEFAULT false,
    "expected_return_date" DATE,
    "notes" TEXT,
    "patient_charge" DECIMAL(12,2) NOT NULL,
    "item_base_price" DECIMAL(12,2),
    "lab_id" UUID,
    "lab_cost" DECIMAL(12,2),
    "assigned_by" UUID,
    "assigned_at" TIMESTAMPTZ(3),
    "sent_at" TIMESTAMPTZ(3),
    "status" "lab_case_status" NOT NULL DEFAULT 'draft',
    "cancel_reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lab_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_case_status_history" (
    "id" UUID NOT NULL,
    "lab_case_id" UUID NOT NULL,
    "from_status" "lab_case_status",
    "to_status" "lab_case_status" NOT NULL,
    "note" TEXT,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_case_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_payments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "lab_case_id" UUID NOT NULL,
    "type" "payment_type" NOT NULL DEFAULT 'payment',
    "method" "payment_method" NOT NULL DEFAULT 'cash',
    "amount" DECIMAL(12,2) NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "paid_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_lab_items_org_type" ON "lab_items"("organization_id", "treatment_type");

-- CreateIndex
CREATE UNIQUE INDEX "lab_items_organization_id_name_key" ON "lab_items"("organization_id", "name");

-- CreateIndex
CREATE INDEX "idx_labs_org" ON "labs"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "labs_organization_id_name_key" ON "labs"("organization_id", "name");

-- CreateIndex
CREATE INDEX "idx_lab_cases_org_status" ON "lab_cases"("organization_id", "status");

-- CreateIndex
CREATE INDEX "idx_lab_cases_patient" ON "lab_cases"("patient_id");

-- CreateIndex
CREATE INDEX "idx_lab_cases_doctor" ON "lab_cases"("doctor_id");

-- CreateIndex
CREATE INDEX "idx_lab_cases_lab" ON "lab_cases"("lab_id");

-- CreateIndex
CREATE UNIQUE INDEX "lab_cases_organization_id_case_number_key" ON "lab_cases"("organization_id", "case_number");

-- CreateIndex
CREATE INDEX "idx_lab_case_history_case" ON "lab_case_status_history"("lab_case_id");

-- CreateIndex
CREATE INDEX "idx_lab_payments_org" ON "lab_payments"("organization_id");

-- CreateIndex
CREATE INDEX "idx_lab_payments_case" ON "lab_payments"("lab_case_id");

-- AddForeignKey
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_treatment_plan_item_id_fkey" FOREIGN KEY ("treatment_plan_item_id") REFERENCES "treatment_plan_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_lab_item_id_fkey" FOREIGN KEY ("lab_item_id") REFERENCES "lab_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_lab_id_fkey" FOREIGN KEY ("lab_id") REFERENCES "labs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_case_status_history" ADD CONSTRAINT "lab_case_status_history_lab_case_id_fkey" FOREIGN KEY ("lab_case_id") REFERENCES "lab_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_case_status_history" ADD CONSTRAINT "lab_case_status_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_payments" ADD CONSTRAINT "lab_payments_lab_case_id_fkey" FOREIGN KEY ("lab_case_id") REFERENCES "lab_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_payments" ADD CONSTRAINT "lab_payments_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------
-- CHECK CONSTRAINTS (hand-added — not expressible in schema.prisma; see
-- the migration-drift WARNING on the LAB ORDERS section there).
-- The service layer enforces all of these first with clean 400s; these
-- are the last line of defense.
-- ---------------------------------------------------------------------

ALTER TABLE "lab_items" ADD CONSTRAINT "lab_items_base_price_positive"
    CHECK ("base_price" IS NULL OR "base_price" > 0);

ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_quantity_positive" CHECK ("quantity" >= 1);
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_patient_charge_positive" CHECK ("patient_charge" > 0);
-- "The doctor can charge anything, but it must be more than the item's
-- actual price" — itemBasePrice is a per-unit snapshot, so compare against
-- it times quantity.
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_charge_above_base_price"
    CHECK ("item_base_price" IS NULL OR "patient_charge" > "item_base_price" * "quantity");
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_lab_cost_positive"
    CHECK ("lab_cost" IS NULL OR "lab_cost" > 0);
-- Once a case has physically left for a lab, it must say which lab.
ALTER TABLE "lab_cases" ADD CONSTRAINT "lab_cases_lab_required_after_sent"
    CHECK ("status" IN ('draft', 'ordered', 'cancelled') OR "lab_id" IS NOT NULL);

ALTER TABLE "lab_payments" ADD CONSTRAINT "lab_payments_amount_positive" CHECK ("amount" > 0);

-- ---------------------------------------------------------------------
-- ROW-LEVEL SECURITY (same defense-in-depth pattern as every other tenant
-- table — see the NOTE in the init migration).
-- ---------------------------------------------------------------------

ALTER TABLE "lab_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "lab_items_tenant_isolation" ON "lab_items"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "labs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "labs_tenant_isolation" ON "labs"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "lab_case_counters" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "lab_case_counters_tenant_isolation" ON "lab_case_counters"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "lab_cases" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "lab_cases_tenant_isolation" ON "lab_cases"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

-- No organization_id of its own — scoped through its parent case, same as
-- appointment_status_history.
ALTER TABLE "lab_case_status_history" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "lab_case_status_history_tenant_isolation" ON "lab_case_status_history"
    USING (EXISTS (
        SELECT 1 FROM "lab_cases" c
        WHERE c.id = "lab_case_status_history"."lab_case_id"
          AND c.organization_id = current_setting('app.current_org_id', true)::uuid
    ));

ALTER TABLE "lab_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "lab_payments_tenant_isolation" ON "lab_payments"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);
