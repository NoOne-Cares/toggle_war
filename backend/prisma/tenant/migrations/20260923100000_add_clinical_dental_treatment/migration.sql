-- CreateEnum
CREATE TYPE "encounter_status" AS ENUM ('in_progress', 'completed', 'cancelled');
CREATE TYPE "tooth_surface" AS ENUM ('mesial', 'distal', 'occlusal', 'buccal', 'lingual', 'incisal', 'whole');
CREATE TYPE "chart_entry_status" AS ENUM ('existing', 'planned', 'in_progress', 'completed');
CREATE TYPE "treatment_plan_status" AS ENUM ('proposed', 'active', 'completed', 'cancelled');
CREATE TYPE "plan_item_status" AS ENUM ('proposed', 'accepted', 'in_progress', 'completed', 'cancelled');

-- CreateTable
CREATE TABLE "diagnosis_categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "diagnosis_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "diagnosis_categories_name_key" ON "diagnosis_categories"("name");

-- CreateTable
CREATE TABLE "diagnoses" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "category_id" UUID,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "diagnoses_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "diagnoses_organization_id_name_key" ON "diagnoses"("organization_id", "name");
CREATE INDEX "idx_diagnoses_org" ON "diagnoses"("organization_id");

-- CreateTable
CREATE TABLE "procedure_categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "procedure_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "procedure_categories_name_key" ON "procedure_categories"("name");

-- CreateTable
CREATE TABLE "procedures" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "category_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "requires_tooth" BOOLEAN NOT NULL DEFAULT true,
    "requires_surface" BOOLEAN NOT NULL DEFAULT false,
    "default_price" DECIMAL(12,2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "procedures_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "procedures_organization_id_name_key" ON "procedures"("organization_id", "name");
CREATE INDEX "idx_procedures_org_category" ON "procedures"("organization_id", "category_id");

-- CreateTable
CREATE TABLE "clinical_encounters" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "appointment_id" UUID,
    "status" "encounter_status" NOT NULL DEFAULT 'in_progress',
    "chief_complaint" TEXT,
    "notes" TEXT,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "clinical_encounters_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "idx_encounters_org" ON "clinical_encounters"("organization_id");
CREATE INDEX "idx_encounters_patient" ON "clinical_encounters"("patient_id");
CREATE INDEX "idx_encounters_doctor_date" ON "clinical_encounters"("doctor_id", "started_at");

-- CreateTable
CREATE TABLE "tooth_findings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "encounter_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "tooth_number" TEXT NOT NULL,
    "surfaces" "tooth_surface"[] DEFAULT ARRAY['whole']::"tooth_surface"[],
    "finding" TEXT NOT NULL,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tooth_findings_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "idx_findings_org" ON "tooth_findings"("organization_id");
CREATE INDEX "idx_findings_patient_tooth" ON "tooth_findings"("patient_id", "tooth_number");

-- CreateTable
CREATE TABLE "tooth_diagnoses" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "encounter_id" UUID NOT NULL,
    "finding_id" UUID,
    "patient_id" UUID NOT NULL,
    "tooth_number" TEXT NOT NULL,
    "surfaces" "tooth_surface"[] DEFAULT ARRAY['whole']::"tooth_surface"[],
    "diagnosis_id" UUID,
    "custom_diagnosis" TEXT,
    "notes" TEXT,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tooth_diagnoses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tooth_diagnoses_diagnosis_present" CHECK ("diagnosis_id" IS NOT NULL OR "custom_diagnosis" IS NOT NULL)
);
CREATE INDEX "idx_tooth_diagnoses_org" ON "tooth_diagnoses"("organization_id");
CREATE INDEX "idx_tooth_diagnoses_patient_tooth" ON "tooth_diagnoses"("patient_id", "tooth_number");

-- CreateTable
CREATE TABLE "dental_chart_entries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "encounter_id" UUID,
    "tooth_number" TEXT NOT NULL,
    "surface" "tooth_surface" NOT NULL DEFAULT 'whole',
    "condition" TEXT NOT NULL,
    "status" "chart_entry_status" NOT NULL DEFAULT 'existing',
    "diagnosis_id" UUID,
    "treatment_plan_item_id" UUID,
    "superseded_by" UUID,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dental_chart_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "idx_chart_org" ON "dental_chart_entries"("organization_id");
CREATE INDEX "idx_chart_patient_tooth" ON "dental_chart_entries"("patient_id", "tooth_number");
-- Fast "current chart" lookup — partial index, hand-added (see WARNING in schema.prisma).
CREATE INDEX "idx_chart_current" ON "dental_chart_entries"("patient_id", "tooth_number") WHERE "superseded_by" IS NULL;

-- CreateTable
CREATE TABLE "treatment_plans" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "status" "treatment_plan_status" NOT NULL DEFAULT 'proposed',
    "estimated_visits" INTEGER,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "treatment_plans_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "idx_treatment_plans_org" ON "treatment_plans"("organization_id");
CREATE INDEX "idx_treatment_plans_patient" ON "treatment_plans"("patient_id");

-- CreateTable
CREATE TABLE "treatment_plan_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "treatment_plan_id" UUID NOT NULL,
    "encounter_id" UUID,
    "diagnosis_id" UUID,
    "tooth_number" TEXT,
    "surfaces" "tooth_surface"[],
    "procedure_id" UUID,
    "custom_procedure_label" TEXT,
    "default_price" DECIMAL(12,2),
    "agreed_price" DECIMAL(12,2) NOT NULL,
    "price_override_reason" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "phase" INTEGER NOT NULL DEFAULT 1,
    "status" "plan_item_status" NOT NULL DEFAULT 'proposed',
    "notes" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "treatment_plan_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "treatment_plan_items_procedure_present" CHECK ("procedure_id" IS NOT NULL OR "custom_procedure_label" IS NOT NULL),
    CONSTRAINT "treatment_plan_items_price_override" CHECK (
        "default_price" IS NULL
        OR "agreed_price" = "default_price"
        OR "price_override_reason" IS NOT NULL
    )
);
CREATE INDEX "idx_plan_items_org" ON "treatment_plan_items"("organization_id");
CREATE INDEX "idx_plan_items_plan" ON "treatment_plan_items"("treatment_plan_id");
CREATE INDEX "idx_plan_items_encounter" ON "treatment_plan_items"("encounter_id");

-- AddForeignKey
-- organization_id is never a real FK in this schema (organizations live in
-- the separate control database) — see every other org-scoped table above.
ALTER TABLE "diagnoses" ADD CONSTRAINT "diagnoses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "diagnosis_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "procedures" ADD CONSTRAINT "procedures_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "procedure_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "clinical_encounters" ADD CONSTRAINT "clinical_encounters_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "clinical_encounters" ADD CONSTRAINT "clinical_encounters_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "clinical_encounters" ADD CONSTRAINT "clinical_encounters_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "tooth_findings" ADD CONSTRAINT "tooth_findings_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tooth_findings" ADD CONSTRAINT "tooth_findings_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tooth_findings" ADD CONSTRAINT "tooth_findings_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tooth_diagnoses" ADD CONSTRAINT "tooth_diagnoses_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tooth_diagnoses" ADD CONSTRAINT "tooth_diagnoses_finding_id_fkey" FOREIGN KEY ("finding_id") REFERENCES "tooth_findings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "tooth_diagnoses" ADD CONSTRAINT "tooth_diagnoses_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tooth_diagnoses" ADD CONSTRAINT "tooth_diagnoses_diagnosis_id_fkey" FOREIGN KEY ("diagnosis_id") REFERENCES "diagnoses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "tooth_diagnoses" ADD CONSTRAINT "tooth_diagnoses_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dental_chart_entries" ADD CONSTRAINT "dental_chart_entries_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dental_chart_entries" ADD CONSTRAINT "dental_chart_entries_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dental_chart_entries" ADD CONSTRAINT "dental_chart_entries_diagnosis_id_fkey" FOREIGN KEY ("diagnosis_id") REFERENCES "tooth_diagnoses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dental_chart_entries" ADD CONSTRAINT "dental_chart_entries_superseded_by_fkey" FOREIGN KEY ("superseded_by") REFERENCES "dental_chart_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dental_chart_entries" ADD CONSTRAINT "dental_chart_entries_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- treatment_plan_item_id FK added after treatment_plan_items exists below.

ALTER TABLE "treatment_plans" ADD CONSTRAINT "treatment_plans_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "treatment_plans" ADD CONSTRAINT "treatment_plans_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "treatment_plan_items" ADD CONSTRAINT "treatment_plan_items_treatment_plan_id_fkey" FOREIGN KEY ("treatment_plan_id") REFERENCES "treatment_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "treatment_plan_items" ADD CONSTRAINT "treatment_plan_items_encounter_id_fkey" FOREIGN KEY ("encounter_id") REFERENCES "clinical_encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "treatment_plan_items" ADD CONSTRAINT "treatment_plan_items_diagnosis_id_fkey" FOREIGN KEY ("diagnosis_id") REFERENCES "tooth_diagnoses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "treatment_plan_items" ADD CONSTRAINT "treatment_plan_items_procedure_id_fkey" FOREIGN KEY ("procedure_id") REFERENCES "procedures"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "treatment_plan_items" ADD CONSTRAINT "treatment_plan_items_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "dental_chart_entries" ADD CONSTRAINT "dental_chart_entries_treatment_plan_item_id_fkey" FOREIGN KEY ("treatment_plan_item_id") REFERENCES "treatment_plan_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------
-- ROW-LEVEL SECURITY (same defense-in-depth pattern as every other tenant
-- table — see the NOTE in the init migration about the app currently
-- connecting as DB owner). diagnosis_categories/procedure_categories are
-- pure global lookup tables (no organization_id), so no RLS there, same as
-- `permissions`. diagnoses/procedures allow NULL organization_id through
-- (the global system catalog) in addition to the caller's own org.
-- ---------------------------------------------------------------------

ALTER TABLE "diagnoses" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "diagnoses_tenant_isolation" ON "diagnoses"
    USING ("organization_id" IS NULL OR "organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "procedures" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "procedures_tenant_isolation" ON "procedures"
    USING ("organization_id" IS NULL OR "organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "clinical_encounters" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "clinical_encounters_tenant_isolation" ON "clinical_encounters"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "tooth_findings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tooth_findings_tenant_isolation" ON "tooth_findings"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "tooth_diagnoses" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tooth_diagnoses_tenant_isolation" ON "tooth_diagnoses"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "dental_chart_entries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "dental_chart_entries_tenant_isolation" ON "dental_chart_entries"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "treatment_plans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "treatment_plans_tenant_isolation" ON "treatment_plans"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "treatment_plan_items" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "treatment_plan_items_tenant_isolation" ON "treatment_plan_items"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);
