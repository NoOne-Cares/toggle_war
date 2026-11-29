-- CreateEnum
CREATE TYPE "treatment_image_kind" AS ENUM ('xray', 'photo', 'scan', 'other');

-- CreateEnum
CREATE TYPE "treatment_image_stage" AS ENUM ('before', 'during', 'after');

-- CreateTable
CREATE TABLE "treatment_item_images" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "treatment_plan_item_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "kind" "treatment_image_kind" NOT NULL DEFAULT 'photo',
    "stage" "treatment_image_stage",
    "caption" TEXT,
    "taken_at" TIMESTAMPTZ(3),
    "url" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),
    "deleted_by" UUID,

    CONSTRAINT "treatment_item_images_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_treatment_images_item" ON "treatment_item_images"("treatment_plan_item_id");

-- CreateIndex
CREATE INDEX "idx_treatment_images_org_patient" ON "treatment_item_images"("organization_id", "patient_id");

-- AddForeignKey
ALTER TABLE "treatment_item_images" ADD CONSTRAINT "treatment_item_images_treatment_plan_item_id_fkey" FOREIGN KEY ("treatment_plan_item_id") REFERENCES "treatment_plan_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_item_images" ADD CONSTRAINT "treatment_item_images_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_item_images" ADD CONSTRAINT "treatment_item_images_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_item_images" ADD CONSTRAINT "treatment_item_images_deleted_by_fkey" FOREIGN KEY ("deleted_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- RLS (CLAUDE.md rule #1)
ALTER TABLE "treatment_item_images" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "treatment_item_images_tenant_isolation" ON "treatment_item_images"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);
