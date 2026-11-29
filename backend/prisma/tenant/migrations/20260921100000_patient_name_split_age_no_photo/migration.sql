-- Patients: split full_name into first_name/last_name, replace dob with age,
-- and drop photo_url (patients don't need a photo). No backfill — no patient
-- rows exist yet.

-- DropIndex (trigram search was on full_name)
DROP INDEX IF EXISTS "idx_patients_name_trgm";

-- AlterTable
ALTER TABLE "patients" DROP COLUMN "full_name";
ALTER TABLE "patients" DROP COLUMN "dob";
ALTER TABLE "patients" DROP COLUMN "photo_url";
ALTER TABLE "patients" ADD COLUMN "first_name" TEXT NOT NULL;
ALTER TABLE "patients" ADD COLUMN "last_name" TEXT NOT NULL;
ALTER TABLE "patients" ADD COLUMN "age" INTEGER;

-- CreateIndex (fuzzy search, replacing the one on full_name)
CREATE INDEX "idx_patients_first_name_trgm" ON "patients" USING gin ("first_name" gin_trgm_ops);
CREATE INDEX "idx_patients_last_name_trgm" ON "patients" USING gin ("last_name" gin_trgm_ops);
