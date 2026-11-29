-- One treatment plan item can now cover a tooth, a hand-picked group of
-- teeth, a quadrant, an arch or the whole mouth — at ONE agreed price.
-- Billing already sums agreed_price per item, so a quadrant charged as one
-- item is one charge on the patient's balance. A quadrant item and items for
-- individual teeth inside it coexist (different procedures, separate charges).
-- See TreatmentPlanItem.scope in schema.prisma and treatment.service.ts.

-- CreateEnum
CREATE TYPE "item_scope" AS ENUM ('tooth', 'teeth', 'quadrant', 'arch', 'mouth');

-- CreateEnum
CREATE TYPE "pricing_unit" AS ENUM ('tooth', 'quadrant', 'arch', 'mouth');

-- AlterTable
ALTER TABLE "procedures" ADD COLUMN     "pricing_unit" "pricing_unit" NOT NULL DEFAULT 'tooth';

-- AlterTable
ALTER TABLE "treatment_plan_items" ADD COLUMN     "covered_teeth" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "region" TEXT,
ADD COLUMN     "scope" "item_scope" NOT NULL DEFAULT 'tooth';

-- ---------------------------------------------------------------------
-- BACKFILL existing plan items.
-- ---------------------------------------------------------------------

-- Tooth items cover their own tooth.
UPDATE "treatment_plan_items"
SET "scope" = 'tooth', "covered_teeth" = ARRAY["tooth_number"]
WHERE "tooth_number" IS NOT NULL;

-- Toothless items were region work, named only in the note the frontend
-- wrote. Match those names; anything else becomes full mouth. Permanent
-- teeth are assumed (the note never said which dentition).
UPDATE "treatment_plan_items"
SET "scope" = 'quadrant',
    "region" = r.region,
    "covered_teeth" = r.teeth
FROM (VALUES
    ('Upper right quadrant', 'UR', ARRAY['11','12','13','14','15','16','17','18']),
    ('Upper left quadrant',  'UL', ARRAY['21','22','23','24','25','26','27','28']),
    ('Lower left quadrant',  'LL', ARRAY['31','32','33','34','35','36','37','38']),
    ('Lower right quadrant', 'LR', ARRAY['41','42','43','44','45','46','47','48'])
) AS r(note, region, teeth)
WHERE "treatment_plan_items"."tooth_number" IS NULL
  AND "treatment_plan_items"."notes" = r.note;

UPDATE "treatment_plan_items"
SET "scope" = 'arch',
    "region" = r.region,
    "covered_teeth" = r.teeth
FROM (VALUES
    ('Upper arch', 'upper', ARRAY['11','12','13','14','15','16','17','18','21','22','23','24','25','26','27','28']),
    ('Lower arch', 'lower', ARRAY['31','32','33','34','35','36','37','38','41','42','43','44','45','46','47','48'])
) AS r(note, region, teeth)
WHERE "treatment_plan_items"."tooth_number" IS NULL
  AND "treatment_plan_items"."notes" = r.note;

UPDATE "treatment_plan_items"
SET "scope" = 'mouth',
    "region" = NULL,
    "covered_teeth" = ARRAY[
        '11','12','13','14','15','16','17','18','21','22','23','24','25','26','27','28',
        '31','32','33','34','35','36','37','38','41','42','43','44','45','46','47','48'
    ]
WHERE "tooth_number" IS NULL AND "scope" = 'tooth';

-- ---------------------------------------------------------------------
-- CHECKs: the backstop behind createPlanItemSchema (same "app check first,
-- DB constraint last" pattern as treatment_plan_items_price_override).
-- ---------------------------------------------------------------------
ALTER TABLE "treatment_plan_items" ADD CONSTRAINT "treatment_plan_items_scope_tooth" CHECK (
    ("scope" = 'tooth' AND "tooth_number" IS NOT NULL)
    OR ("scope" <> 'tooth' AND "tooth_number" IS NULL AND COALESCE(cardinality("covered_teeth"), 0) >= 1)
);

ALTER TABLE "treatment_plan_items" ADD CONSTRAINT "treatment_plan_items_scope_region" CHECK (
    ("scope" = 'quadrant' AND "region" IN ('UR', 'UL', 'LL', 'LR'))
    OR ("scope" = 'arch' AND "region" IN ('upper', 'lower'))
    OR ("scope" NOT IN ('quadrant', 'arch') AND "region" IS NULL)
);

-- CreateIndex
CREATE INDEX "idx_plan_items_covered_teeth" ON "treatment_plan_items" USING GIN ("covered_teeth");

-- ---------------------------------------------------------------------
-- What the built-in (global) catalog procedures are priced per. Everything
-- not listed stays 'tooth'. Mirrors scripts/seed-clinical-catalog.ts.
-- ---------------------------------------------------------------------
UPDATE "procedures" SET "pricing_unit" = 'quadrant'
WHERE "organization_id" IS NULL AND "name" IN (
    'Scaling and root planing (per quadrant)'
);

UPDATE "procedures" SET "pricing_unit" = 'arch'
WHERE "organization_id" IS NULL AND "name" IN (
    'Complete upper denture', 'Complete lower denture', 'Immediate denture', 'Overdenture',
    'Implant-retained denture', 'Implant-supported denture',
    'Acrylic partial denture', 'Cast metal partial denture', 'Flexible partial denture',
    'Interim / flipper partial',
    'Chairside reline', 'Laboratory reline', 'Rebase', 'Soft reline',
    'Occlusal guard (nightguard)', 'Sports mouthguard', 'Snoring / sleep apnea appliance', 'TMJ splint',
    'Take-home whitening trays', 'Retainers (fixed / removable)', 'Palatal expander'
);

UPDATE "procedures" SET "pricing_unit" = 'mouth'
WHERE "organization_id" IS NULL AND "name" IN (
    'Comprehensive oral exam', 'Periodic oral exam', 'Limited/problem-focused exam', 'Emergency exam',
    'Periodontal evaluation', 'Pediatric exam', 'Oral cancer screening', 'Caries risk assessment',
    'Consultation / second opinion',
    'Panoramic X-ray', 'Full mouth series (FMX)', 'Cephalometric X-ray', 'CBCT / 3D scan',
    'Intraoral photos', 'Study models / digital scans',
    'Adult prophylaxis', 'Child prophylaxis', 'Fluoride varnish', 'Fluoride gel/foam treatment',
    'Oral hygiene instruction', 'Nutritional / diet counseling', 'Tobacco cessation counseling',
    'Full mouth debridement', 'Periodontal maintenance',
    'Traditional braces', 'Ceramic braces', 'Lingual braces', 'Clear aligners',
    'Interceptive orthodontics', 'Orthodontic adjustment', 'Braces removal', 'Ortho retention',
    'In-office whitening', 'Smile makeover', 'Fluoride treatment', 'Behavior management'
);
