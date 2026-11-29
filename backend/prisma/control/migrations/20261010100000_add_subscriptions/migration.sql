-- Subscription plans (Free / Pro / Pro+), regional price books, add-ons,
-- usage metering and Razorpay billing state. See the Plan / PricingRegion /
-- Subscription doc comments in schema.prisma and
-- src/modules/subscription/entitlement.service.ts.

-- CreateEnum
CREATE TYPE "billing_interval" AS ENUM ('monthly', 'yearly');

-- CreateEnum
CREATE TYPE "addon_kind" AS ENUM ('storage', 'whatsapp', 'sms');

-- CreateEnum
CREATE TYPE "addon_billing" AS ENUM ('recurring', 'one_time');

-- CreateEnum
CREATE TYPE "subscription_status" AS ENUM ('pending', 'active', 'past_due', 'cancelled');

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "pricing_region_id" UUID,
ADD COLUMN     "purge_after" TIMESTAMPTZ(3),
ADD COLUMN     "trial_ends_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "plans" ADD COLUMN     "code" TEXT,
ADD COLUMN     "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sms_messages_per_month" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "trial_days" INTEGER,
ADD COLUMN     "whatsapp_messages_per_month" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "pricing_regions" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "country_codes" TEXT[],
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_regions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_prices" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "region_id" UUID NOT NULL,
    "interval" "billing_interval" NOT NULL DEFAULT 'monthly',
    "amount" DECIMAL(12,2) NOT NULL,
    "razorpay_plan_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "plan_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "addons" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "addon_kind" NOT NULL,
    "billing" "addon_billing" NOT NULL,
    "unit_amount" BIGINT NOT NULL,
    "validity_days" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "addons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "addon_prices" (
    "id" UUID NOT NULL,
    "addon_id" UUID NOT NULL,
    "region_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "razorpay_plan_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "addon_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "interval" "billing_interval" NOT NULL DEFAULT 'monthly',
    "status" "subscription_status" NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paid_through" TIMESTAMPTZ(3),
    "razorpay_subscription_id" TEXT,
    "pending_plan_id" UUID,
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_addons" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "addon_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" "subscription_status" NOT NULL,
    "currency" TEXT NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "paid_through" TIMESTAMPTZ(3),
    "razorpay_subscription_id" TEXT,
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscription_addons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_credits" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "channel" "addon_kind" NOT NULL,
    "remaining" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "razorpay_payment_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_counters" (
    "organization_id" UUID NOT NULL,
    "metric" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "usage_counters_pkey" PRIMARY KEY ("organization_id","metric","period_start")
);

-- CreateTable
CREATE TABLE "payment_webhook_events" (
    "event_id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "processed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "billing_invoices" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "razorpay_payment_id" TEXT NOT NULL,
    "razorpay_subscription_id" TEXT,
    "description" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "period_start" TIMESTAMPTZ(3),
    "period_end" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pricing_regions_code_key" ON "pricing_regions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "plan_prices_razorpay_plan_id_key" ON "plan_prices"("razorpay_plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "plan_prices_plan_id_region_id_interval_key" ON "plan_prices"("plan_id", "region_id", "interval");

-- CreateIndex
CREATE UNIQUE INDEX "addons_code_key" ON "addons"("code");

-- CreateIndex
CREATE UNIQUE INDEX "addon_prices_razorpay_plan_id_key" ON "addon_prices"("razorpay_plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "addon_prices_addon_id_region_id_key" ON "addon_prices"("addon_id", "region_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_organization_id_key" ON "subscriptions"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_razorpay_subscription_id_key" ON "subscriptions"("razorpay_subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_addons_razorpay_subscription_id_key" ON "subscription_addons"("razorpay_subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_addons_organization_id_addon_id_key" ON "subscription_addons"("organization_id", "addon_id");

-- CreateIndex
CREATE UNIQUE INDEX "message_credits_razorpay_payment_id_key" ON "message_credits"("razorpay_payment_id");

-- CreateIndex
CREATE INDEX "idx_message_credits_org" ON "message_credits"("organization_id", "channel", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoices_razorpay_payment_id_key" ON "billing_invoices"("razorpay_payment_id");

-- CreateIndex
CREATE INDEX "idx_billing_invoices_org" ON "billing_invoices"("organization_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

-- AddForeignKey
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_pricing_region_id_fkey" FOREIGN KEY ("pricing_region_id") REFERENCES "pricing_regions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "pricing_regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addon_prices" ADD CONSTRAINT "addon_prices_addon_id_fkey" FOREIGN KEY ("addon_id") REFERENCES "addons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addon_prices" ADD CONSTRAINT "addon_prices_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "pricing_regions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_addons" ADD CONSTRAINT "subscription_addons_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_addons" ADD CONSTRAINT "subscription_addons_addon_id_fkey" FOREIGN KEY ("addon_id") REFERENCES "addons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------
-- SEED: plans. Message allowances are placeholders until pricing for
-- WhatsApp/SMS is decided — edit these rows, no code change needed.
-- 1 GB = 1073741824 bytes.
-- ---------------------------------------------------------------------
INSERT INTO "plans" ("id", "name", "code", "storage_limit_bytes", "features", "whatsapp_messages_per_month", "sms_messages_per_month", "trial_days", "price_monthly", "overage_price_per_10gb", "is_active") VALUES
    (gen_random_uuid(), 'Free', 'free',     1073741824,  ARRAY[]::TEXT[], 100,  100,  30,   0.00,    NULL,  true),
    (gen_random_uuid(), 'Pro',  'pro',      10737418240, ARRAY[]::TEXT[], 500,  500,  NULL, 2999.00, 99.00, true),
    (gen_random_uuid(), 'Pro+', 'pro_plus', 53687091200, ARRAY['analytics', 'advanced_billing', 'dedicated_db', 'priority_support']::TEXT[], 2000, 2000, NULL, 4999.00, 99.00, true);

-- ---------------------------------------------------------------------
-- SEED: pricing regions. Prices are set per market for local purchasing
-- power, not converted from INR. A country not listed anywhere falls back
-- to the default (TIER2_USD).
-- ---------------------------------------------------------------------
INSERT INTO "pricing_regions" ("id", "code", "name", "currency", "country_codes", "is_default") VALUES
    (gen_random_uuid(), 'IN', 'India', 'INR', ARRAY['IN'], false),
    (gen_random_uuid(), 'US', 'United States', 'USD', ARRAY['US', 'PR'], false),
    (gen_random_uuid(), 'EU', 'Eurozone', 'EUR', ARRAY['DE', 'FR', 'IT', 'ES', 'NL', 'BE', 'AT', 'IE', 'FI', 'PT', 'LU', 'GR', 'SK', 'SI', 'EE', 'LV', 'LT', 'CY', 'MT', 'HR'], false),
    (gen_random_uuid(), 'GB', 'United Kingdom', 'GBP', ARRAY['GB'], false),
    (gen_random_uuid(), 'AU', 'Australia', 'AUD', ARRAY['AU'], false),
    (gen_random_uuid(), 'CA', 'Canada', 'CAD', ARRAY['CA'], false),
    (gen_random_uuid(), 'AE', 'United Arab Emirates', 'AED', ARRAY['AE'], false),
    (gen_random_uuid(), 'SG', 'Singapore', 'SGD', ARRAY['SG'], false),
    (gen_random_uuid(), 'TIER1_USD', 'Other high-income markets', 'USD',
        ARRAY['CH', 'NO', 'SE', 'DK', 'IS', 'NZ', 'JP', 'KR', 'IL', 'HK', 'TW', 'QA', 'KW', 'SA', 'BH', 'OM'], false),
    (gen_random_uuid(), 'TIER2_USD', 'Upper-middle-income markets', 'USD',
        ARRAY['MY', 'TH', 'CN', 'TR', 'MX', 'BR', 'AR', 'CL', 'CO', 'PE', 'ZA', 'PL', 'CZ', 'HU', 'RO', 'BG', 'RS', 'MU', 'MV', 'KZ', 'CR', 'PA', 'UY', 'DO'], true),
    (gen_random_uuid(), 'TIER3_USD', 'Lower-middle-income markets', 'USD',
        ARRAY['BD', 'PK', 'NP', 'LK', 'BT', 'MM', 'ID', 'PH', 'VN', 'KH', 'LA', 'EG', 'MA', 'TN', 'DZ', 'NG', 'KE', 'GH', 'TZ', 'UG', 'ET', 'ZM', 'ZW', 'JO', 'LB', 'IQ', 'UZ', 'KG', 'TJ', 'BO', 'HN', 'NI', 'SV', 'GT', 'MN', 'AF', 'SN', 'CI', 'CM', 'RW', 'MZ'], false);

-- Monthly plan prices per region: (region, Pro, Pro+). The free plan has
-- no price rows — it's never charged.
INSERT INTO "plan_prices" ("id", "plan_id", "region_id", "interval", "amount")
SELECT gen_random_uuid(), p."id", r."id", 'monthly', CASE p."code" WHEN 'pro' THEN v.pro ELSE v.pro_plus END
FROM (VALUES
    ('IN',        2999.00, 4999.00),
    ('US',          79.00,  129.00),
    ('EU',          75.00,  119.00),
    ('GB',          65.00,   99.00),
    ('AU',         119.00,  189.00),
    ('CA',         105.00,  169.00),
    ('AE',         249.00,  399.00),
    ('SG',          99.00,  159.00),
    ('TIER1_USD',   79.00,  129.00),
    ('TIER2_USD',   45.00,   75.00),
    ('TIER3_USD',   29.00,   49.00)
) AS v(region_code, pro, pro_plus)
JOIN "pricing_regions" r ON r."code" = v.region_code
JOIN "plans" p ON p."code" IN ('pro', 'pro_plus');

-- ---------------------------------------------------------------------
-- SEED: add-ons. Message packs are inactive until their prices are
-- decided — add addon_prices rows and flip is_active to sell them.
-- ---------------------------------------------------------------------
INSERT INTO "addons" ("id", "code", "name", "kind", "billing", "unit_amount", "validity_days", "is_active") VALUES
    (gen_random_uuid(), 'storage_10gb', 'Extra storage (10 GB)', 'storage', 'recurring', 10737418240, NULL, true),
    (gen_random_uuid(), 'whatsapp_pack_1000', 'WhatsApp messages (1,000)', 'whatsapp', 'one_time', 1000, 365, false),
    (gen_random_uuid(), 'sms_pack_1000', 'SMS messages (1,000)', 'sms', 'one_time', 1000, 365, false);

INSERT INTO "addon_prices" ("id", "addon_id", "region_id", "amount")
SELECT gen_random_uuid(), a."id", r."id", v.amount
FROM (VALUES
    ('IN', 99.00), ('US', 5.00), ('EU', 5.00), ('GB', 4.00), ('AU', 8.00), ('CA', 7.00),
    ('AE', 15.00), ('SG', 7.00), ('TIER1_USD', 5.00), ('TIER2_USD', 3.00), ('TIER3_USD', 2.00)
) AS v(region_code, amount)
JOIN "pricing_regions" r ON r."code" = v.region_code
JOIN "addons" a ON a."code" = 'storage_10gb';

-- ---------------------------------------------------------------------
-- BACKFILL existing organizations.
-- ---------------------------------------------------------------------
UPDATE "organizations" o
SET "pricing_region_id" = COALESCE(
    (SELECT r."id" FROM "pricing_regions" r WHERE o."country_code" = ANY (r."country_codes") LIMIT 1),
    (SELECT r."id" FROM "pricing_regions" r WHERE r."is_default")
);

-- Paying legacy plans → a manual, non-expiring subscription on the nearest
-- new plan at the price they were paying, so nobody loses access on deploy.
-- Move them onto Razorpay deliberately (admin) later.
INSERT INTO "subscriptions" ("id", "organization_id", "plan_id", "status", "currency", "amount", "paid_through", "updated_at")
SELECT gen_random_uuid(), o."id", np."id", 'active', 'INR', lp."price_monthly", NULL, CURRENT_TIMESTAMP
FROM "organizations" o
JOIN "plans" lp ON lp."id" = o."plan_id" AND lp."name" IN ('Starter', 'Growth', 'Clinic Pro')
JOIN "plans" np ON np."code" = CASE lp."name" WHEN 'Starter' THEN 'pro' ELSE 'pro_plus' END
WHERE o."deleted_at" IS NULL;

UPDATE "organizations" o
SET "plan_id" = s."plan_id"
FROM "subscriptions" s
WHERE s."organization_id" = o."id";

-- Everyone else (Trial, or no plan) → Free, with a fresh 30 days counted
-- from this deploy rather than from signup, so no existing org is locked
-- or wiped by surprise.
UPDATE "organizations"
SET "plan_id" = (SELECT "id" FROM "plans" WHERE "code" = 'free'),
    "trial_ends_at" = CURRENT_TIMESTAMP + INTERVAL '30 days'
WHERE "id" NOT IN (SELECT "organization_id" FROM "subscriptions");

-- Purge scheduling moves from "cancelled_at + 30 days" (hardcoded in the
-- retention worker) to purge_after — carry over already-cancelled orgs.
UPDATE "organizations"
SET "purge_after" = "cancelled_at" + INTERVAL '30 days'
WHERE "status" = 'cancelled' AND "cancelled_at" IS NOT NULL AND "data_purged_at" IS NULL;

UPDATE "plans" SET "is_active" = false WHERE "code" IS NULL;
