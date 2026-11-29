-- CreateEnum
CREATE TYPE "blood_sugar_type" AS ENUM ('fasting', 'random', 'post_prandial');

-- AlterTable
ALTER TABLE "clinical_encounters"
    ADD COLUMN "bp_systolic" INTEGER,
    ADD COLUMN "bp_diastolic" INTEGER,
    ADD COLUMN "pulse_rate" INTEGER,
    ADD COLUMN "respiratory_rate" INTEGER,
    ADD COLUMN "temperature" DECIMAL(4,1),
    ADD COLUMN "blood_sugar" DECIMAL(5,1),
    ADD COLUMN "blood_sugar_type" "blood_sugar_type";

-- Hand-added backstops for clinical_encounters_vitals_schema rules (not
-- expressible in schema.prisma): BP is recorded as a pair with systolic
-- above diastolic, and a sugar type only makes sense with a sugar reading.
ALTER TABLE "clinical_encounters"
    ADD CONSTRAINT "clinical_encounters_bp_pair_check"
        CHECK ((bp_systolic IS NULL) = (bp_diastolic IS NULL)),
    ADD CONSTRAINT "clinical_encounters_bp_order_check"
        CHECK (bp_systolic IS NULL OR bp_systolic > bp_diastolic),
    ADD CONSTRAINT "clinical_encounters_blood_sugar_type_check"
        CHECK (blood_sugar_type IS NULL OR blood_sugar IS NOT NULL);
