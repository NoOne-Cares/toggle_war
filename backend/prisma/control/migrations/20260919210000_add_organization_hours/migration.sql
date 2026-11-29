-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "closing_time" TEXT NOT NULL DEFAULT '20:00',
ADD COLUMN     "opening_time" TEXT NOT NULL DEFAULT '08:00';

-- NOTE: "idx_organizations_slug" is intentionally NOT recreated here.
-- Prisma's diff wants to because it can't express its partial
-- `WHERE deleted_at IS NULL` clause (added by hand in the init migration) —
-- recreating it full-table would just be index bloat with no schema change
-- intended. Same drift pattern as idx_sessions_user/idx_users_org in the
-- tenant schema's migrations — see the NOTE there.
