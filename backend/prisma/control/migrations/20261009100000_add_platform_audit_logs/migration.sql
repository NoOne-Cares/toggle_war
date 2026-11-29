-- CreateTable
CREATE TABLE "platform_audit_logs" (
    "id" UUID NOT NULL,
    "super_admin_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID,
    "target_organization_id" UUID,
    "changes" JSONB,
    "metadata" JSONB,
    "ip_address" INET,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_platform_audit_logs_created_at" ON "platform_audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "idx_platform_audit_logs_org" ON "platform_audit_logs"("target_organization_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_platform_audit_logs_admin" ON "platform_audit_logs"("super_admin_id", "created_at");

-- Append-only: no UPDATE or DELETE, ever.
CREATE FUNCTION "platform_audit_logs_append_only"() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'platform_audit_logs is append-only (% rejected)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "platform_audit_logs_append_only"
    BEFORE UPDATE OR DELETE ON "platform_audit_logs"
    FOR EACH ROW EXECUTE FUNCTION "platform_audit_logs_append_only"();
