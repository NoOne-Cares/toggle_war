import { getTenantDb } from "@/lib/tenant-db";
import { passwordHash, sha256, generateOpaqueToken, safeCompare } from "@/lib/hash";
import { AppError } from "@/middlewares/error-handler";
import { rethrowAsAppError } from "@/lib/prisma-errors";
import { parseOpaqueToken } from "@/modules/auth/auth.service";
import { CreateInviteInput, AcceptInviteInput } from "@/modules/invites/invite.validation";
import { auditService } from "@/modules/audit/audit.service";

const INVITE_EXPIRY_MINUTES = 15;

async function createInvite(organizationId: string, invitedById: string, input: CreateInviteInput) {
  const tenantDb = await getTenantDb(organizationId);

  const role = await tenantDb.role.findUnique({
    where: { organizationId_name: { organizationId, name: input.role } },
  });
  if (!role) {
    throw new AppError(`Role "${input.role}" does not exist for this organization`, 400);
  }

  const existingUser = await tenantDb.user.findFirst({
    where: { organizationId, email: input.email, deletedAt: null },
  });
  if (existingUser) {
    throw new AppError("A user with this email already belongs to your organization", 409);
  }

  // A previously removed user with this email is reactivated on accept (see
  // acceptInvite), so their own old registration number / colour code must
  // not count as "already in use" by someone else.
  const removedUser = await tenantDb.user.findFirst({
    where: { organizationId, email: input.email, deletedAt: { not: null } },
    select: { id: true },
  });
  const notRemovedUser = removedUser ? { NOT: { id: removedUser.id } } : {};

  if (input.registrationNumber) {
    const duplicateRegistration = await tenantDb.user.findFirst({
      where: { organizationId, registrationNumber: input.registrationNumber, ...notRemovedUser },
    });
    if (duplicateRegistration) {
      throw new AppError("Registration number is already in use in this organization", 409);
    }
  }

  if (input.colorCode) {
    const duplicateColor = await tenantDb.user.findFirst({
      where: { organizationId, colorCode: input.colorCode, ...notRemovedUser },
    });
    if (duplicateColor) {
      throw new AppError("Color code is already in use in this organization", 409);
    }
  }

  const expiresAt = new Date(Date.now() + INVITE_EXPIRY_MINUTES * 60 * 1000);

  const invite = await tenantDb.invite.create({
    data: {
      organizationId,
      email: input.email,
      roleId: role.id,
      department: input.department,
      registrationNumber: input.registrationNumber,
      colorCode: input.colorCode,
      invitedById,
      tokenHash: "pending",
      expiresAt,
    },
  });

  const rawToken = `${organizationId}.${invite.id}.${generateOpaqueToken()}`;

  await tenantDb.$transaction([
    tenantDb.invite.update({
      where: { id: invite.id },
      data: { tokenHash: sha256(rawToken) },
    }),
    auditService.record(tenantDb, {
      organizationId,
      actorId: invitedById,
      action: "invite.create",
      entityType: "invite",
      entityId: invite.id,
      metadata: { email: input.email, role: input.role },
    }),
  ]);

  return { invite, rawToken };
}

async function acceptInvite(input: AcceptInviteInput) {
  const parsed = parseOpaqueToken(input.token);
  if (!parsed) {
    throw new AppError("Invalid invite token", 400);
  }

  const tenantDb = await getTenantDb(parsed.organizationId);
  const invite = await tenantDb.invite.findUnique({ where: { id: parsed.entityId }, include: { role: true } });
  if (!invite) {
    throw new AppError("Invalid or expired invite", 400);
  }

  if (invite.status === "pending" && invite.expiresAt < new Date()) {
    await tenantDb.invite.update({ where: { id: invite.id }, data: { status: "expired" } });
    throw new AppError("Invalid or expired invite", 400);
  }

  if (invite.status !== "pending") {
    throw new AppError("Invalid or expired invite", 400);
  }

  if (!safeCompare(sha256(input.token), invite.tokenHash)) {
    throw new AppError("Invalid invite token", 400);
  }

  const passwordHashValue = await passwordHash.hash(input.password);

  const user = await tenantDb
    .$transaction(async (tx) => {
      const profile = {
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        department: invite.department,
        registrationNumber: invite.registrationNumber,
        colorCode: invite.colorCode,
        passwordHash: passwordHashValue,
      };

      // Someone removed from the clinic keeps their (soft-deleted) row, which
      // still holds the email behind a unique index. Bring that same row back
      // rather than inserting a duplicate: the id stays the same, so their
      // past appointments, encounters and payments remain attributed to them.
      const removedUser = await tx.user.findFirst({
        where: { organizationId: invite.organizationId, email: invite.email, deletedAt: { not: null } },
        select: { id: true },
      });

      const user = removedUser
        ? await tx.user.update({
            where: { id: removedUser.id },
            data: { ...profile, deletedAt: null, status: "active", mfaEnabled: false, mfaSecret: null },
          })
        : await tx.user.create({
            data: { organizationId: invite.organizationId, email: invite.email, ...profile },
          });

      // The old role (if any) must not carry over — the invite decides it.
      if (removedUser) {
        await tx.userRole.deleteMany({ where: { userId: user.id } });
      }
      await tx.userRole.create({ data: { userId: user.id, roleId: invite.roleId } });

      await tx.invite.update({
        where: { id: invite.id },
        data: { status: "accepted", acceptedAt: new Date() },
      });

      await auditService.record(tx, {
        organizationId: invite.organizationId,
        actorId: user.id,
        action: "invite.accept",
        entityType: "invite",
        entityId: invite.id,
        metadata: { email: invite.email, role: invite.role.name, reactivated: Boolean(removedUser) },
      });

      return user;
    })
    .catch(rethrowAsAppError);

  return { user, organizationId: invite.organizationId, roleName: invite.role.name };
}

async function listPendingInvites(organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.invite.findMany({
    where: { organizationId, status: "pending", expiresAt: { gt: new Date() } },
    include: { role: true },
    orderBy: { createdAt: "desc" },
  });
}

async function revokeInvite(organizationId: string, inviteId: string) {
  const tenantDb = await getTenantDb(organizationId);

  const invite = await tenantDb.invite.findFirst({ where: { id: inviteId, organizationId } });
  if (!invite) {
    throw new AppError("Invite not found", 404);
  }

  if (invite.status !== "pending") {
    throw new AppError("Only a pending invite can be revoked", 409);
  }

  await tenantDb.$transaction([
    tenantDb.invite.update({ where: { id: inviteId }, data: { status: "revoked" } }),
    auditService.record(tenantDb, {
      organizationId,
      action: "invite.revoke",
      entityType: "invite",
      entityId: inviteId,
      metadata: { email: invite.email },
    }),
  ]);
}

export const inviteService = {
  createInvite,
  acceptInvite,
  listPendingInvites,
  revokeInvite,
};
