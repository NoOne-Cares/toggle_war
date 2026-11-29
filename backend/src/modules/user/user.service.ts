import { Prisma, User } from "@/generated/tenant-client";
import { getTenantDb } from "@/lib/tenant-db";
import { AppError } from "@/middlewares/error-handler";
import { rethrowAsAppError } from "@/lib/prisma-errors";
import { formatDisplayName } from "@/modules/user/user.util";
import { DOCTOR_ROLE, DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import { auditService } from "@/modules/audit/audit.service";

const baseSelect = {
  id: true,
  organizationId: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  department: true,
  registrationNumber: true,
  colorCode: true,
  photoUrl: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  userRoles: { select: { role: { select: { name: true } } } },
} satisfies Prisma.UserSelect;

interface ProfileFields {
  firstName?: string;
  lastName?: string;
  phone?: string;
  photoUrl?: string;
  photoKey?: string;
  photoSizeBytes?: number;
}

type RawUser = Prisma.UserGetPayload<{ select: typeof baseSelect }>;

interface DoctorFields {
  department?: string;
  registrationNumber?: string;
  colorCode?: string;
}

function toPublicUser(user: RawUser) {
  const roles = user.userRoles.map((ur) => ur.role.name);
  const { userRoles: _userRoles, ...rest } = user;
  return { ...rest, roles, displayName: formatDisplayName(user, roles) };
}

function ensureDoctorFields(user: User, fields: DoctorFields) {
  const missing: string[] = [];
  if (!fields.department && !user.department) missing.push("department");
  if (!fields.registrationNumber && !user.registrationNumber) missing.push("registrationNumber");
  if (!fields.colorCode && !user.colorCode) missing.push("colorCode");

  if (missing.length > 0) {
    throw new AppError(`Missing required Doctor field(s): ${missing.join(", ")}`, 400);
  }
}

async function findAllInOrg(organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  const users = await tenantDb.user.findMany({
    where: { organizationId, deletedAt: null },
    select: baseSelect,
  });
  return users.map(toPublicUser);
}

async function findById(id: string, organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  const user = await tenantDb.user.findFirst({ where: { id, organizationId, deletedAt: null }, select: baseSelect });
  return user ? toPublicUser(user) : null;
}

async function findDoctorsInOrg(organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  const users = await tenantDb.user.findMany({
    where: {
      organizationId,
      deletedAt: null,
      userRoles: { some: { role: { name: DOCTOR_ROLE } } },
    },
    select: baseSelect,
    orderBy: { firstName: "asc" },
  });
  return users.map(toPublicUser);
}

// Who gets account/billing emails (trial ending, payment overdue).
async function findAdminEmails(organizationId: string): Promise<string[]> {
  const tenantDb = await getTenantDb(organizationId);
  const users = await tenantDb.user.findMany({
    where: {
      organizationId,
      deletedAt: null,
      status: "active",
      userRoles: { some: { role: { name: DEFAULT_ADMIN_ROLE } } },
    },
    select: { email: true },
  });
  return users.map((u) => u.email).filter((email): email is string => Boolean(email));
}

async function addRole(userId: string, organizationId: string, roleName: string, fields: DoctorFields = {}) {
  const tenantDb = await getTenantDb(organizationId);

  const user = await tenantDb.user.findFirst({ where: { id: userId, organizationId, deletedAt: null } });
  if (!user) {
    throw new AppError("User not found in this organization", 404);
  }

  if (roleName === DOCTOR_ROLE) {
    ensureDoctorFields(user, fields);
  }

  const role = await tenantDb.role.findUnique({
    where: { organizationId_name: { organizationId, name: roleName } },
  });
  if (!role) {
    throw new AppError(`Role "${roleName}" does not exist for this organization`, 400);
  }

  await tenantDb
    .$transaction([
      tenantDb.userRole.upsert({
        where: { userId_roleId: { userId, roleId: role.id } },
        update: {},
        create: { userId, roleId: role.id },
      }),
      ...(Object.keys(fields).length > 0
        ? [tenantDb.user.update({ where: { id: userId }, data: fields })]
        : []),
      auditService.record(tenantDb, {
        organizationId,
        action: "user.role_add",
        entityType: "user",
        entityId: userId,
        metadata: { role: roleName },
      }),
    ])
    .catch(rethrowAsAppError);

  return findById(userId, organizationId);
}

// `actingUserId` — the caller — is required so an Org Admin can't replace
// their OWN roles away from Org Admin and lock themselves out. They can
// still freely change any OTHER user's roles, including away from Org
// Admin (e.g. demoting a co-admin).
async function changeRole(
  userId: string,
  organizationId: string,
  roleName: string,
  fields: DoctorFields = {},
  actingUserId?: string,
) {
  const tenantDb = await getTenantDb(organizationId);

  const user = await tenantDb.user.findFirst({
    where: { id: userId, organizationId, deletedAt: null },
    include: { userRoles: { include: { role: true } } },
  });
  if (!user) {
    throw new AppError("User not found in this organization", 404);
  }

  const isSelf = userId === actingUserId;
  const currentlyOrgAdmin = user.userRoles.some((ur) => ur.role.name === DEFAULT_ADMIN_ROLE);
  if (isSelf && currentlyOrgAdmin && roleName !== DEFAULT_ADMIN_ROLE) {
    throw new AppError("You cannot change your own Org Admin role to a different role", 403);
  }

  if (roleName === DOCTOR_ROLE) {
    ensureDoctorFields(user, fields);
  }

  const role = await tenantDb.role.findUnique({
    where: { organizationId_name: { organizationId, name: roleName } },
  });
  if (!role) {
    throw new AppError(`Role "${roleName}" does not exist for this organization`, 400);
  }

  await tenantDb
    .$transaction([
      tenantDb.userRole.deleteMany({ where: { userId } }),
      tenantDb.userRole.create({ data: { userId, roleId: role.id } }),
      ...(Object.keys(fields).length > 0
        ? [tenantDb.user.update({ where: { id: userId }, data: fields })]
        : []),
      auditService.record(tenantDb, {
        organizationId,
        actorId: actingUserId,
        action: "user.role_change",
        entityType: "user",
        entityId: userId,
        changes: { roles: { from: user.userRoles.map((ur) => ur.role.name), to: [roleName] } },
      }),
    ])
    .catch(rethrowAsAppError);

  return findById(userId, organizationId);
}

async function updateDoctorProfile(userId: string, organizationId: string, fields: DoctorFields) {
  const tenantDb = await getTenantDb(organizationId);

  const user = await tenantDb.user.findFirst({
    where: { id: userId, organizationId, deletedAt: null },
    include: { userRoles: { include: { role: true } } },
  });
  if (!user) {
    throw new AppError("User not found in this organization", 404);
  }

  const isDoctor = user.userRoles.some((ur) => ur.role.name === DOCTOR_ROLE);
  if (!isDoctor) {
    throw new AppError("These fields can only be set for users with the Doctor role", 400);
  }

  await tenantDb.user.update({ where: { id: userId }, data: fields }).catch(rethrowAsAppError);

  return findById(userId, organizationId);
}

// Used by the controller before replacing a photo — the old object's key
// and size are needed to delete it from R2 and true up the org's storage
// usage (see storage-quota.ts), and neither is exposed on the public User
// shape (baseSelect), hence this separate lookup.
async function getPhotoMeta(userId: string, organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.user.findFirst({
    where: { id: userId, organizationId, deletedAt: null },
    select: { photoKey: true, photoSizeBytes: true },
  });
}

// Self-service profile fields — deliberately excludes email (login-sensitive,
// changing it is out of scope here) and the Doctor-only fields, which have
// their own route (PATCH /users/:id/doctor-profile) with their own rules.
// `photoUrl`/`photoKey`/`photoSizeBytes` arrive already uploaded to R2 by
// the controller.
async function updateProfile(userId: string, organizationId: string, fields: ProfileFields) {
  const tenantDb = await getTenantDb(organizationId);

  const user = await tenantDb.user.findFirst({ where: { id: userId, organizationId, deletedAt: null } });
  if (!user) {
    throw new AppError("User not found in this organization", 404);
  }

  await tenantDb.user.update({ where: { id: userId }, data: fields }).catch(rethrowAsAppError);

  return findById(userId, organizationId);
}

// Soft-delete only (sets deletedAt, same as the rest of this schema) — the
// row and its role/audit history stay, they just stop showing up anywhere
// scoped by deletedAt: null. Also revokes any active sessions so existing
// refresh tokens stop working immediately. An Org Admin can delete any
// OTHER user in the org, but never their own account through this route.
async function deleteUser(userId: string, organizationId: string, actingUserId: string) {
  const tenantDb = await getTenantDb(organizationId);

  const user = await tenantDb.user.findFirst({ where: { id: userId, organizationId, deletedAt: null } });
  if (!user) {
    throw new AppError("User not found in this organization", 404);
  }

  if (userId === actingUserId) {
    throw new AppError("You cannot delete your own account", 403);
  }

  await tenantDb.$transaction([
    tenantDb.user.update({ where: { id: userId }, data: { deletedAt: new Date() } }),
    tenantDb.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
    auditService.record(tenantDb, {
      organizationId,
      actorId: actingUserId,
      action: "user.delete",
      entityType: "user",
      entityId: userId,
      metadata: { email: user.email },
    }),
  ]);
}

export const userService = {
  findAllInOrg,
  findDoctorsInOrg,
  findAdminEmails,
  findById,
  addRole,
  changeRole,
  deleteUser,
  updateDoctorProfile,
  updateProfile,
  getPhotoMeta,
};
