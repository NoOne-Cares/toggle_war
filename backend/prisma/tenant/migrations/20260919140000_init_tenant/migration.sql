CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('active', 'invited', 'disabled');

-- CreateEnum
CREATE TYPE "invite_status" AS ENUM ('pending', 'accepted', 'revoked', 'expired');

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_system" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "department" TEXT,
    "registration_number" TEXT,
    "color_code" TEXT,
    "password_hash" TEXT,
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mfa_secret" TEXT,
    "status" "user_status" NOT NULL DEFAULT 'active',
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "users_contact_present" CHECK ("email" IS NOT NULL OR "phone" IS NOT NULL)
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "invites" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role_id" UUID NOT NULL,
    "department" TEXT,
    "registration_number" TEXT,
    "color_code" TEXT,
    "invited_by_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "status" "invite_status" NOT NULL DEFAULT 'pending',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "user_agent" TEXT,
    "ip_address" INET,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex (partial: only non-deleted-org-scoped roles need it; kept simple/full here)
CREATE INDEX "idx_roles_org" ON "roles"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "roles_organization_id_name_key" ON "roles"("organization_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex (partial: only non-deleted users)
CREATE INDEX "idx_users_org" ON "users"("organization_id") WHERE "deleted_at" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "users_org_email_unique" ON "users"("organization_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "users_org_phone_unique" ON "users"("organization_id", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "users_org_registration_number_unique" ON "users"("organization_id", "registration_number");

-- CreateIndex
CREATE UNIQUE INDEX "users_org_color_code_unique" ON "users"("organization_id", "color_code");

-- CreateIndex
CREATE INDEX "idx_invites_org" ON "invites"("organization_id");

-- CreateIndex
CREATE INDEX "idx_invites_email" ON "invites"("email");

-- CreateIndex (partial: only active, non-revoked sessions)
CREATE INDEX "idx_sessions_user" ON "user_sessions"("user_id") WHERE "revoked_at" IS NULL;

-- CreateIndex
CREATE INDEX "idx_sessions_org" ON "user_sessions"("organization_id");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invites" ADD CONSTRAINT "invites_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invites" ADD CONSTRAINT "invites_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------
-- ROW-LEVEL SECURITY (defense-in-depth for the default shared tenant DB —
-- multiple organizations' rows coexist here, distinguished only by
-- organization_id. A dedicated (post-separation) database only ever has
-- rows for one org, so these policies are harmless there too.
--
-- NOTE: the app currently connects as the DB owner, which bypasses RLS by
-- default. Effective once queries run as a restricted role:
--   CREATE ROLE app_user LOGIN PASSWORD '...' NOBYPASSRLS;
--   GRANT SELECT, INSERT, UPDATE, DELETE ON users, roles, user_sessions, user_roles, invites TO app_user;
--   ALTER TABLE users FORCE ROW LEVEL SECURITY; -- (repeat per table)
-- ---------------------------------------------------------------------

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "users_tenant_isolation" ON "users"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "roles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "roles_tenant_isolation" ON "roles"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "user_sessions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "sessions_tenant_isolation" ON "user_sessions"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE "invites" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "invites_tenant_isolation" ON "invites"
    USING ("organization_id" = current_setting('app.current_org_id', true)::uuid);
