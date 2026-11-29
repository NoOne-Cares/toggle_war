-- Switches pricing to INR and flat "₹X per extra 10GB" overage (was
-- per-GB/month); removes the Unlimited tier (product decision: no
-- unlimited plan for now). See the Plan model's doc comment in
-- schema.prisma.

-- NOTE: hand-edited to use RENAME COLUMN (preserving existing values)
-- instead of the DROP+ADD Prisma's diff proposes, and to skip the
-- "idx_organizations_slug" drift statement — see the NOTE in the
-- add_plans_and_storage migration.

ALTER TABLE "plans" RENAME COLUMN "overage_price_per_gb_monthly" TO "overage_price_per_10gb";

-- No organization was ever assigned the Unlimited plan (verified before
-- writing this migration) — plan_id has ON DELETE SET NULL regardless, so
-- this is safe even if that weren't true.
DELETE FROM "plans" WHERE "name" = 'Unlimited';

UPDATE "plans" SET "price_monthly" = 1999.00, "overage_price_per_10gb" = 199.00 WHERE "name" = 'Starter';
UPDATE "plans" SET "price_monthly" = 4999.00, "overage_price_per_10gb" = 199.00 WHERE "name" = 'Growth';
UPDATE "plans" SET "price_monthly" = 8999.00, "overage_price_per_10gb" = 199.00 WHERE "name" = 'Clinic Pro';
-- Trial keeps price_monthly = 0.00 and overage_price_per_10gb = NULL (no
-- self-serve overage on the free tier).
