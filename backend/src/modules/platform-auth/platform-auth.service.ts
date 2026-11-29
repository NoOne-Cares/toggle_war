import { SuperAdmin } from "@/generated/control-client";
import { controlDb } from "@/lib/control-prisma";
import { env } from "@/config/env";
import { passwordHash, sha256, generateOpaqueToken, safeCompare } from "@/lib/hash";
import { signPlatformAccessToken } from "@/lib/jwt";
import { AppError } from "@/middlewares/error-handler";
import { PlatformLoginInput } from "@/modules/platform-auth/platform-auth.validation";
import { platformAuditService } from "@/modules/audit/platform-audit.service";

interface RequestMeta {
  userAgent?: string;
  ip?: string;
}

function sanitizeSuperAdmin(admin: SuperAdmin) {
  const { passwordHash: _passwordHash, ...safe } = admin;
  return safe;
}

async function issueTokens(superAdminId: string, meta: RequestMeta = {}) {
  const accessToken = signPlatformAccessToken({ sub: superAdminId });

  const expiresAt = new Date(Date.now() + env.jwt.refreshExpiresInDays * 24 * 60 * 60 * 1000);

  const session = await controlDb.superAdminSession.create({
    data: {
      superAdminId,
      refreshTokenHash: "pending",
      userAgent: meta.userAgent,
      ipAddress: meta.ip,
      expiresAt,
    },
  });

  const refreshToken = `${session.id}.${generateOpaqueToken()}`;

  await controlDb.superAdminSession.update({
    where: { id: session.id },
    data: { refreshTokenHash: sha256(refreshToken) },
  });

  return { accessToken, refreshToken, expiresAt };
}

async function login(input: PlatformLoginInput, meta: RequestMeta = {}) {
  const admin = await controlDb.superAdmin.findUnique({ where: { email: input.email } });

  const recordFailure = (reason: string) =>
    platformAuditService.record({
      superAdminId: admin?.id ?? null,
      action: "platform.login_failed",
      entityType: "super_admin",
      entityId: admin?.id,
      metadata: { email: input.email, reason },
    });

  if (!admin) {
    await recordFailure("unknown_admin");
    throw new AppError("Invalid credentials", 401);
  }

  const validPassword = await passwordHash.verify(admin.passwordHash, input.password);
  if (!validPassword) {
    await recordFailure("wrong_password");
    throw new AppError("Invalid credentials", 401);
  }

  if (admin.status !== "active") {
    await recordFailure(`status_${admin.status}`);
    throw new AppError("Account is not active", 403);
  }

  await controlDb.superAdmin.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });

  await platformAuditService.record({
    superAdminId: admin.id,
    action: "platform.login",
    entityType: "super_admin",
    entityId: admin.id,
  });

  const tokens = await issueTokens(admin.id, meta);

  return { admin: sanitizeSuperAdmin(admin), ...tokens };
}

async function refresh(refreshToken: string, meta: RequestMeta = {}) {
  const [sessionId] = refreshToken.split(".");
  if (!sessionId) {
    throw new AppError("Invalid refresh token", 401);
  }

  const session = await controlDb.superAdminSession.findUnique({ where: { id: sessionId } });
  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    throw new AppError("Invalid or expired refresh token", 401);
  }

  if (!safeCompare(sha256(refreshToken), session.refreshTokenHash)) {
    throw new AppError("Invalid refresh token", 401);
  }

  await controlDb.superAdminSession.update({
    where: { id: session.id },
    data: { revokedAt: new Date() },
  });

  return issueTokens(session.superAdminId, {
    userAgent: meta.userAgent ?? session.userAgent ?? undefined,
    ip: meta.ip ?? session.ipAddress ?? undefined,
  });
}

async function logout(refreshToken: string) {
  const [sessionId] = refreshToken.split(".");
  if (!sessionId) return;

  await controlDb.superAdminSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

async function findById(id: string) {
  const admin = await controlDb.superAdmin.findUnique({ where: { id } });
  return admin ? sanitizeSuperAdmin(admin) : null;
}

export const platformAuthService = {
  login,
  refresh,
  logout,
  findById,
};
