-- CreateEnum
CREATE TYPE "preferred_channel" AS ENUM ('whatsapp', 'sms', 'email');

-- CreateEnum
CREATE TYPE "appointment_status" AS ENUM ('requested', 'confirmed', 'checked_in', 'in_consultation', 'completed', 'cancelled', 'no_show', 'rescheduled');

-- CreateEnum
CREATE TYPE "appointment_source" AS ENUM ('doctor', 'receptionist', 'admin', 'whatsapp_bot', 'booking_link', 'walk_in');

-- CreateTable
CREATE TABLE "patients" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "dob" DATE,
    "gender" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" JSONB,
    "emergency_contact" JSONB,
    "photo_url" TEXT,
    "preferred_channel" "preferred_channel" NOT NULL DEFAULT 'whatsapp',
    "allergies" TEXT[],
    "medications" TEXT[],
    "medical_history" JSONB,
    "insurance_info" JSONB,
    "tags" TEXT[],
    "source" TEXT,
    "referred_by_patient_id" UUID,
    "registered_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "patients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_types" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "default_duration_minutes" INTEGER NOT NULL DEFAULT 15,
    "color" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "appointment_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "appointment_type_id" UUID,
    "status" "appointment_status" NOT NULL DEFAULT 'requested',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "source" "appointment_source" NOT NULL,
    "created_by" UUID,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_status_history" (
    "id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "from_status" "appointment_status",
    "to_status" "appointment_status" NOT NULL,
    "changed_by" UUID,
    "changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_patients_org" ON "patients"("organization_id");

-- CreateIndex
CREATE INDEX "idx_patients_org_phone" ON "patients"("organization_id", "phone");

-- CreateIndex
CREATE INDEX "idx_appointment_types_org" ON "appointment_types"("organization_id");

-- CreateIndex
CREATE INDEX "idx_appt_org_status" ON "appointments"("organization_id", "status");

-- CreateIndex
CREATE INDEX "idx_appt_patient" ON "appointments"("patient_id");

-- CreateIndex
CREATE INDEX "idx_appt_doctor" ON "appointments"("doctor_id");

-- CreateIndex
CREATE INDEX "idx_appt_status_history_appt" ON "appointment_status_history"("appointment_id");

-- NOTE: "idx_sessions_user" and "idx_users_org" are intentionally NOT
-- recreated here. Prisma's diff wants to because it can't express their
-- partial `WHERE deleted_at/revoked_at IS NULL` clauses (added by hand in
-- the init migration) — recreating them full-table would just be index
-- bloat with no schema change intended.

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_referred_by_patient_id_fkey" FOREIGN KEY ("referred_by_patient_id") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_registered_by_fkey" FOREIGN KEY ("registered_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_appointment_type_id_fkey" FOREIGN KEY ("appointment_type_id") REFERENCES "appointment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_status_history" ADD CONSTRAINT "appointment_status_history_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_status_history" ADD CONSTRAINT "appointment_status_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------
-- EXTENSIONS
-- ---------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pg_trgm";     -- fuzzy patient search at scale
CREATE EXTENSION IF NOT EXISTS "btree_gist";  -- exclusion constraint on appointment time ranges

-- CreateIndex (fuzzy search)
CREATE INDEX "idx_patients_name_trgm" ON "patients" USING gin ("full_name" gin_trgm_ops);
CREATE INDEX "idx_patients_phone_trgm" ON "patients" USING gin ("phone" gin_trgm_ops);

-- ---------------------------------------------------------------------
-- DOUBLE-BOOKING GUARD (DB-level last line of defense — see CLAUDE.md
-- rule #5. AppointmentService.book() is the primary check; this exclusion
-- constraint is what makes a race between two concurrent bookings for the
-- same doctor fail atomically instead of silently overlapping.)
-- ---------------------------------------------------------------------

-- Generated column mirroring [starts_at, ends_at) as a range type, since
-- Prisma has no native range type — the app reads/writes starts_at/ends_at
-- as plain columns and this stays in sync automatically.
ALTER TABLE "appointments" ADD COLUMN "time_range" tstzrange
    GENERATED ALWAYS AS (tstzrange("starts_at", "ends_at", '[)')) STORED;

ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_double_booking"
    EXCLUDE USING gist ("doctor_id" WITH =, "time_range" WITH &&)
    WHERE ("status" NOT IN ('cancelled', 'no_show'));

-- ---------------------------------------------------------------------
-- ROW-LEVEL SECURITY (same defense-in-depth pattern as the init migration —
-- see the NOTE there about the app currently connecting as DB owner).
-- ---------------------------------------------------------------------

ALTER TABLE "patients" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "patients_tenant_isolation" ON "patients"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "appointment_types" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "appointment_types_tenant_isolation" ON "appointment_types"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "appointments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "appointments_tenant_isolation" ON "appointments"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

-- appointment_status_history has no organization_id of its own (it's a pure
-- audit trail of an appointment) — isolation is via the parent appointment.
ALTER TABLE "appointment_status_history" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "appointment_status_history_tenant_isolation" ON "appointment_status_history"
    USING (EXISTS (
        SELECT 1 FROM "appointments" a
        WHERE a.id = "appointment_status_history"."appointment_id"
          AND a.organization_id = current_setting('app.current_org_id', true)::uuid
    ));
