-- Adds R2 object-key + size tracking to users.photo_url, used to delete the
-- old object and true up Organization.storageUsedBytes when a profile
-- photo is replaced (see src/lib/storage-quota.ts).

-- NOTE: hand-edited to drop the spurious drift statements `prisma migrate
-- diff` always proposes for this schema (dropping the trgm indexes and the
-- generated time_range column, recreating idx_sessions_user/idx_users_org
-- as non-partial) — see the WARNING comment above the Patient model in
-- schema.prisma. Do NOT reintroduce those statements here.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "photo_key" TEXT,
ADD COLUMN     "photo_size_bytes" INTEGER;
