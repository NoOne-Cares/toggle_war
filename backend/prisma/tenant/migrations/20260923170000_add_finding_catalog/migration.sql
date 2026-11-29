-- CreateTable
CREATE TABLE "finding_categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "finding_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "finding_categories_name_key" ON "finding_categories"("name");

-- CreateTable
CREATE TABLE "findings_catalog" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "category_id" UUID,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "findings_catalog_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "findings_catalog_organization_id_name_key" ON "findings_catalog"("organization_id", "name");
CREATE INDEX "idx_findings_catalog_org" ON "findings_catalog"("organization_id");

-- AlterTable
ALTER TABLE "tooth_findings" ADD COLUMN "finding_id" UUID;

-- AddForeignKey
ALTER TABLE "findings_catalog" ADD CONSTRAINT "findings_catalog_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "finding_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "tooth_findings" ADD CONSTRAINT "tooth_findings_finding_id_fkey" FOREIGN KEY ("finding_id") REFERENCES "findings_catalog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------
-- ROW-LEVEL SECURITY (same pattern as diagnoses/procedures — allows NULL
-- organization_id through, since that's the global system catalog).
-- ---------------------------------------------------------------------

ALTER TABLE "findings_catalog" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "findings_catalog_tenant_isolation" ON "findings_catalog"
    USING ("organization_id" IS NULL OR "organization_id" = current_setting('app.current_org_id', true)::uuid);
