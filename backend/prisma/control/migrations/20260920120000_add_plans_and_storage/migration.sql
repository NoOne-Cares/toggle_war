CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "cancelled_at" TIMESTAMP(3),
ADD COLUMN     "data_purged_at" TIMESTAMP(3),
ADD COLUMN     "extra_storage_bytes" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "plan_id" UUID,
ADD COLUMN     "storage_used_bytes" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "storage_limit_bytes" BIGINT,
    "price_monthly" DECIMAL(12,2) NOT NULL,
    "overage_price_per_gb_monthly" DECIMAL(12,2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plans_name_key" ON "plans"("name");

-- NOTE: "idx_organizations_slug" is intentionally NOT recreated here — see
-- the equivalent NOTE in the init_control migration; it's a partial index
-- (`WHERE deleted_at IS NULL`) Prisma's diff can't express and always
-- proposes recreating full-table.

-- AddForeignKey
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------
-- SEED PLANS — starter placeholders, not final pricing. Storage limits
-- and prices here are suggestions meant to be tuned once real pricing is
-- decided; nothing in the application hardcodes these values, so editing
-- this table (or inserting new plans) is all that's needed to change them.
-- 1 GB = 1073741824 bytes.
-- ---------------------------------------------------------------------

INSERT INTO "plans" ("id", "name", "storage_limit_bytes", "price_monthly", "overage_price_per_gb_monthly", "is_active") VALUES
    (gen_random_uuid(), 'Trial',      1073741824,    0.00,   NULL, true),
    (gen_random_uuid(), 'Starter',    5368709120,   29.00,   2.00, true),
    (gen_random_uuid(), 'Growth',     26843545600,  79.00,   1.50, true),
    (gen_random_uuid(), 'Clinic Pro', 107374182400, 199.00,  1.00, true),
    (gen_random_uuid(), 'Unlimited',  NULL,          499.00, NULL, true);

-- Backfill every existing organization onto the Trial plan so
-- checkStorageQuota() (which treats a missing plan as zero allowance, not
-- unlimited) doesn't block existing orgs outright. Org Admins can be moved
-- to a different plan via PATCH /admin/organizations/{id}/plan.
UPDATE "organizations" SET "plan_id" = (SELECT "id" FROM "plans" WHERE "name" = 'Trial') WHERE "plan_id" IS NULL;
