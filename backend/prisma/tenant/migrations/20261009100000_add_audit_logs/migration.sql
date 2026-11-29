-- CreateEnum
CREATE TYPE "audit_actor_type" AS ENUM ('user', 'system', 'booking_link', 'whatsapp_bot', 'anonymous');

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "actor_id" UUID,
    "actor_type" "audit_actor_type" NOT NULL DEFAULT 'user',
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID,
    "patient_id" UUID,
    "changes" JSONB,
    "metadata" JSONB,
    "ip_address" INET,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_audit_logs_org_created_at" ON "audit_logs"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_audit_logs_org_entity" ON "audit_logs"("organization_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "idx_audit_logs_org_actor" ON "audit_logs"("organization_id", "actor_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_audit_logs_org_patient" ON "audit_logs"("organization_id", "patient_id", "created_at");


-- RLS (CLAUDE.md rule #1)
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "audit_logs_tenant_isolation" ON "audit_logs"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

-- Append-only (CLAUDE.md rule #6). REVOKE can't enforce this while the app
-- connects as the table owner, so a trigger does. DELETE is allowed only
-- when the data-retention purge sets `app.audit_purge = 'on'` for its
-- transaction (see src/lib/tenant-purge.ts).
CREATE FUNCTION "audit_logs_append_only"() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'DELETE' AND current_setting('app.audit_purge', true) = 'on' THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'audit_logs is append-only (% rejected)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "audit_logs_append_only"
    BEFORE UPDATE OR DELETE ON "audit_logs"
    FOR EACH ROW EXECUTE FUNCTION "audit_logs_append_only"();
