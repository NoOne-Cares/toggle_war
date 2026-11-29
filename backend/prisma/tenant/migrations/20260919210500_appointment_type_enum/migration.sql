-- Replaces the appointment_types lookup table with a fixed enum column
-- directly on appointments, per product decision to keep appointment type
-- a simple fixed catalogue rather than an org-editable table.

-- NOTE: this diff was generated with `prisma migrate diff` and hand-edited
-- to drop the spurious statements Prisma's drift detection always proposes
-- for this schema (dropping the trgm indexes and the generated time_range
-- column, recreating idx_sessions_user/idx_users_org as non-partial) — see
-- the WARNING comment above the Patient model in schema.prisma. Do NOT
-- reintroduce those statements here.

-- CreateEnum
CREATE TYPE "appointment_type" AS ENUM ('consultation', 'cleaning', 'filling', 'root_canal', 'extraction', 'whitening', 'orthodontics', 'implant', 'surgery', 'follow_up', 'emergency', 'other');

-- DropForeignKey
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_appointment_type_id_fkey";

-- AlterTable
ALTER TABLE "appointments" DROP COLUMN "appointment_type_id",
ADD COLUMN     "appointment_type" "appointment_type";

-- DropTable
DROP TABLE "appointment_types";
