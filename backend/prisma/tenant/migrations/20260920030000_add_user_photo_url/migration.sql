-- Adds a profile-photo URL to users (set via PATCH /users/me/photo, which
-- uploads to Cloudinary and stores the resulting secure_url here).

-- NOTE: hand-edited to drop the spurious drift statements
-- `prisma migrate diff` always proposes for this schema (dropping the trgm
-- indexes and the generated time_range column, recreating
-- idx_sessions_user/idx_users_org as non-partial) — see the WARNING
-- comment above the Patient model in schema.prisma. Do NOT reintroduce
-- those statements here.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "photo_url" TEXT;
