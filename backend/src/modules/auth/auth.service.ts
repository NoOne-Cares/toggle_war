import { User } from "@/generated/tenant-client";
import { controlDb } from "@/lib/control-prisma";
import { getTenantDb, getOrganizationBySlug, cacheTenantDb, invalidateOrganizationSlug } from "@/lib/tenant-db";
import { env } from "@/config/env";
import { passwordHash, sha256, generateOpaqueToken, safeCompare } from "@/lib/hash";
import { signAccessToken } from "@/lib/jwt";
import { AppError } from "@/middlewares/error-handler";
import { DEFAULT_ADMIN_ROLE, DOCTOR_ROLE } from "@/modules/auth/roles.constants";
import { seedOrganizationRoles } from "@/modules/auth/tenant-seed";
import { seedOrganizationLabItems } from "@/modules/lab/lab.seed";
import {
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResendOtpInput,
  ResetPasswordInput,
  VerifyOtpInput,
} from "@/modules/auth/auth.validation";
import { consumeOtp, issueOtp, OTP_TTL_MINUTES, OtpPurpose } from "@/lib/otp";
import { emailQueue } from "@/queues/jobs/email.job";
import { formatDisplayName } from "@/modules/user/user.util";
import { userService } from "@/modules/user/user.service";
import { subscriptionService } from "@/modules/subscription/subscription.service";
import { entitlementService } from "@/modules/subscription/entitlement.service";
import { SUBSCRIPTION_ERRORS } from "@/modules/subscription/subscription.constants";
import { sanitizeOrganization } from "@/modules/organization/organization.util";
import { auditService } from "@/modules/audit/audit.service";

interface RequestMeta {
  userAgent?: string;
  ip?: string;
}

const OTP_EMAILS: Record<OtpPurpose, { subject: string; intro: string }> = {
  verify: { subject: "Verify your Predent account", intro: "Your verification code is" },
  reset: { subject: "Reset your Predent password", intro: "Your password reset code is" },
};

// Issues a fresh code and queues the email. Returns false (sending nothing)
// while the previous code's resend cooldown is still running.
async function sendOtp(purpose: OtpPurpose, organizationId: string, email: string): Promise<boolean> {
  const otp = await issueOtp(purpose, organizationId, email);
  if (!otp) return false;

  const { subject, intro } = OTP_EMAILS[purpose];
  await emailQueue.add(`otp-${purpose}`, {
    to: email,
    subject,
    body: `${intro} ${otp}. It expires in ${OTP_TTL_MINUTES} minutes. If you didn't request this, you can ignore this email.`,
  });
  return true;
}

function sanitizeUser(user: User, roles: string[] = []) {
  // photoKey/photoSizeBytes are R2 storage-accounting internals (see
  // storage-quota.ts) — never exposed in any API response, only photoUrl.
  const { passwordHash: _passwordHash, mfaSecret: _mfaSecret, photoKey: _photoKey, photoSizeBytes: _photoSizeBytes, ...safe } = user;
  return { ...safe, displayName: formatDisplayName(user, roles), roles };
}

async function getRoleNames(organizationId: string, userId: string): Promise<string[]> {
  const tenantDb = await getTenantDb(organizationId);
  const userRoles = await tenantDb.userRole.findMany({
    where: { userId },
    include: { role: true },
  });
  return userRoles.map((ur) => ur.role.name);
}

async function issueTokens(organizationId: string, userId: string, meta: RequestMeta = {}) {
  const tenantDb = await getTenantDb(organizationId);
  const roles = await getRoleNames(organizationId, userId);
  const accessToken = signAccessToken({ sub: userId, orgId: organizationId, roles });

  const expiresAt = new Date(Date.now() + env.jwt.refreshExpiresInDays * 24 * 60 * 60 * 1000);

  const session = await tenantDb.userSession.create({
    data: {
      userId,
      organizationId,
      refreshTokenHash: "pending",
      userAgent: meta.userAgent,
      ipAddress: meta.ip,
      expiresAt,
    },
  });

  // Refresh tokens are self-describing (org id embedded) so refresh/logout
  // know which tenant database to look the session up in before they've
  // decoded anything else.
  const refreshToken = `${organizationId}.${session.id}.${generateOpaqueToken()}`;

  await tenantDb.userSession.update({
    where: { id: session.id },
    data: { refreshTokenHash: sha256(refreshToken) },
  });

  return { accessToken, refreshToken, expiresAt, roles };
}

// Removes an organization's rows from whichever tenant database they're in,
// plus its control-plane registry entry. Only ever called on an organization
// whose owner never verified their OTP — an abandoned signup — so a new
// registration can safely reuse the slug / registration number.
async function purgeUnverifiedOrganization(organization: { id: string; slug: string; databaseUrl: string }) {
  const organizationId = organization.id;
  const tenantDb = cacheTenantDb(organizationId, organization.databaseUrl);
  await tenantDb.invite.deleteMany({ where: { organizationId } });
  await tenantDb.user.deleteMany({ where: { organizationId } }); // cascades user_roles, sessions
  await tenantDb.role.deleteMany({ where: { organizationId } }); // cascades role_permissions
  await controlDb.organization.delete({ where: { id: organizationId } });
  await invalidateOrganizationSlug(organization.slug);
}

interface OwnerFields {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  passwordHash: string;
  status: "invited" | "active";
  // Present for an owner who is also a dentist.
  doctor?: { department?: string; registrationNumber?: string; colorCode?: string };
}

// Fills a new organization's tenant data: roles, lab catalog and the owner.
// Shared by registration and instant demos (demo-organization.service.ts).
async function setUpOrganization(organization: { id: string; databaseUrl: string }, owner: OwnerFields) {
  const tenantDb = cacheTenantDb(organization.id, organization.databaseUrl);
  const roleIdByName = await seedOrganizationRoles(tenantDb, organization.id);
  await seedOrganizationLabItems(tenantDb, organization.id);

  const { doctor, ...fields } = owner;
  const user = await tenantDb.user.create({
    data: { organizationId: organization.id, ...fields, ...doctor },
  });

  // Owner-doctor case: the owner holds both Org Admin and Doctor at once,
  // same as any other user who can hold multiple roles.
  const roles = doctor ? [DEFAULT_ADMIN_ROLE, DOCTOR_ROLE] : [DEFAULT_ADMIN_ROLE];
  await tenantDb.userRole.createMany({
    data: roles.map((role) => ({ userId: user.id, roleId: roleIdByName.get(role)! })),
  });

  return { user, roles };
}

async function register(input: RegisterInput) {
  const orgBySlug = await controlDb.organization.findUnique({ where: { slug: input.organizationSlug } });
  const orgByRegistrationNumber = await controlDb.organization.findUnique({
    where: { clinicRegistrationNumber: input.clinicRegistrationNumber },
  });

  const conflicts = [
    orgBySlug && { org: orgBySlug, message: "Organization slug is already taken" },
    orgByRegistrationNumber &&
      orgByRegistrationNumber.id !== orgBySlug?.id && {
        org: orgByRegistrationNumber,
        message: "Clinic registration number is already registered",
      },
  ].filter((c): c is { org: NonNullable<typeof orgBySlug>; message: string } => Boolean(c));

  for (const { org, message } of conflicts) {
    if (org.ownerVerified) {
      throw new AppError(message, 409);
    }
  }
  // Any remaining conflicts are abandoned (never-verified) signups — clear
  // them out so this registration can take the slug / registration number.
  for (const { org } of conflicts) {
    await purgeUnverifiedOrganization(org);
  }

  const passwordHashValue = await passwordHash.hash(input.password);

  // Every organization starts on the free plan's 30-day trial, priced from
  // the region its country falls in (see subscription.service.ts).
  const trialFields = await subscriptionService.trialFieldsForNewOrganization(input.countryCode);

  const organization = await controlDb.organization.create({
    data: {
      name: input.organizationName,
      slug: input.organizationSlug,
      countryCode: input.countryCode,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      city: input.city,
      state: input.state,
      postalCode: input.postalCode,
      clinicRegistrationNumber: input.clinicRegistrationNumber,
      contactNumbers: input.contactNumbers,
      databaseUrl: env.defaultTenantDatabaseUrl,
      ...trialFields,
    },
  });

  const { user, roles } = await setUpOrganization(organization, {
    firstName: input.firstName,
    lastName: input.lastName,
    email: input.email,
    phone: input.phone,
    passwordHash: passwordHashValue,
    status: "invited",
    // Doctor fields are required by the schema's superRefine whenever
    // isDoctor is true (see auth.validation.ts), so these are always
    // present together with the Doctor role.
    ...(input.isDoctor && {
      doctor: {
        department: input.department,
        registrationNumber: input.registrationNumber,
        colorCode: input.colorCode,
      },
    }),
  });

  await sendOtp("verify", organization.id, input.email);

  return {
    organization: sanitizeOrganization(organization),
    user: sanitizeUser(user, roles),
    message: "Enter the OTP sent to your email to verify your account before logging in.",
  };
}

async function verifyOtp(input: VerifyOtpInput, meta: RequestMeta = {}) {
  const organization = await getOrganizationBySlug(input.organizationSlug);
  if (!organization) {
    throw new AppError("Invalid organization, email, or OTP", 400);
  }

  const tenantDb = await getTenantDb(organization.id);
  const user = await tenantDb.user.findFirst({
    where: { organizationId: organization.id, email: input.email, deletedAt: null },
  });
  if (!user) {
    throw new AppError("Invalid organization, email, or OTP", 400);
  }

  if (user.status === "active") {
    throw new AppError("Account is already verified", 409);
  }

  if (!(await consumeOtp("verify", organization.id, input.email, input.otp))) {
    throw new AppError("Invalid or expired OTP", 400);
  }

  const updatedUser = await tenantDb.user.update({
    where: { id: user.id },
    data: { status: "active", lastLoginAt: new Date() },
  });

  await controlDb.organization.update({ where: { id: organization.id }, data: { ownerVerified: true } });
  await invalidateOrganizationSlug(organization.slug);

  await auditService.record(tenantDb, {
    organizationId: organization.id,
    actorId: user.id,
    action: "organization.owner_verified",
    entityType: "user",
    entityId: user.id,
  });

  const { roles, ...tokens } = await issueTokens(organization.id, user.id, meta);

  return { user: sanitizeUser(updatedUser, roles), ...tokens };
}

const RESEND_OTP_MESSAGE = "If this account is awaiting verification, a new code has been sent to its email.";

// Only the unverified owner of an unverified signup can get a new code —
// the same user verifyOtp() would accept.
async function resendVerificationOtp(input: ResendOtpInput) {
  const organization = await getOrganizationBySlug(input.organizationSlug);
  if (!organization || organization.deletedAt || organization.ownerVerified) {
    return { message: RESEND_OTP_MESSAGE };
  }

  const tenantDb = await getTenantDb(organization.id);
  const user = await tenantDb.user.findFirst({
    where: { organizationId: organization.id, email: input.email, deletedAt: null, status: "invited" },
  });
  if (!user) {
    return { message: RESEND_OTP_MESSAGE };
  }

  if (!(await sendOtp("verify", organization.id, input.email))) {
    throw new AppError("Please wait 2 minutes before requesting another code", 429);
  }
  return { message: RESEND_OTP_MESSAGE };
}

const FORGOT_PASSWORD_MESSAGE = "If an account exists for this email, a password reset code has been sent.";

async function findResettableUser(organizationSlug: string, email: string) {
  const organization = await getOrganizationBySlug(organizationSlug);
  if (!organization || organization.deletedAt) return null;

  const tenantDb = await getTenantDb(organization.id);
  const user = await tenantDb.user.findFirst({
    where: { organizationId: organization.id, email, deletedAt: null, status: "active" },
  });
  return user ? { organizationId: organization.id, tenantDb, user } : null;
}

// Always the same response, so it can't be used to discover which emails
// have accounts. A request inside the resend cooldown silently sends nothing.
async function forgotPassword(input: ForgotPasswordInput) {
  const found = await findResettableUser(input.organizationSlug, input.email);
  if (found) {
    await sendOtp("reset", found.organizationId, input.email);
  }
  return { message: FORGOT_PASSWORD_MESSAGE };
}

// Signs the user out everywhere: every refresh token is revoked and no new
// tokens are issued — they log in again with the new password.
async function resetPassword(input: ResetPasswordInput) {
  const found = await findResettableUser(input.organizationSlug, input.email);
  if (!found || !(await consumeOtp("reset", found.organizationId, input.email, input.otp))) {
    throw new AppError("Invalid or expired OTP", 400);
  }

  const { organizationId, tenantDb, user } = found;
  const passwordHashValue = await passwordHash.hash(input.newPassword);

  await tenantDb.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: passwordHashValue } });
    await tx.userSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await auditService.record(tx, {
      organizationId,
      actorId: user.id,
      action: "auth.password_reset",
      entityType: "user",
      entityId: user.id,
    });
  });

  return { message: "Your password has been reset. Please log in with your new password." };
}

// A suspended, cancelled or deleted org gets no new tokens. Uses fresh
// entitlements so a suspension takes effect at once, not after the cache TTL.
async function assertOrganizationNotSuspended(organizationId: string, onDenied?: () => Promise<unknown>) {
  const entitlements = await entitlementService.getFresh(organizationId);
  if (entitlements.accessState === "suspended") {
    await onDenied?.();
    throw new AppError("This organization's account is suspended", 403, { code: SUBSCRIPTION_ERRORS.suspended });
  }
}

async function login(input: LoginInput, meta: RequestMeta = {}) {
  const organization = await getOrganizationBySlug(input.organizationSlug);
  if (!organization || organization.deletedAt) {
    throw new AppError("Invalid credentials", 401);
  }

  const tenantDb = await getTenantDb(organization.id);
  const user = await tenantDb.user.findFirst({
    where: { organizationId: organization.id, email: input.email, deletedAt: null },
  });

  const recordFailure = (reason: string) =>
    auditService.record(tenantDb, {
      organizationId: organization.id,
      actorId: user?.id ?? null,
      actorType: user ? "user" : "anonymous",
      action: "auth.login_failed",
      entityType: "user",
      entityId: user?.id,
      metadata: { email: input.email, reason },
    });

  if (!user || !user.passwordHash) {
    await recordFailure("unknown_user");
    throw new AppError("Invalid credentials", 401);
  }

  const validPassword = await passwordHash.verify(user.passwordHash, input.password);
  if (!validPassword) {
    await recordFailure("wrong_password");
    throw new AppError("Invalid credentials", 401);
  }

  if (user.status === "invited") {
    throw new AppError("Account not verified. Please verify the OTP sent to your email before logging in.", 403);
  }

  if (user.status !== "active") {
    await recordFailure(`status_${user.status}`);
    throw new AppError("Account is not active", 403);
  }

  // Checked after the password so it doesn't reveal which orgs exist. A
  // read-only or locked org can still log in — that's how they pay.
  await assertOrganizationNotSuspended(organization.id, () => recordFailure("organization_suspended"));

  await tenantDb.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  await auditService.record(tenantDb, {
    organizationId: organization.id,
    actorId: user.id,
    action: "auth.login",
    entityType: "user",
    entityId: user.id,
  });

  const { roles, ...tokens } = await issueTokens(organization.id, user.id, meta);

  return { user: sanitizeUser(user, roles), ...tokens };
}

export function parseOpaqueToken(token: string): { organizationId: string; entityId: string } | null {
  const [organizationId, entityId] = token.split(".");
  if (!organizationId || !entityId) return null;
  return { organizationId, entityId };
}

async function refresh(refreshToken: string, meta: RequestMeta = {}) {
  const parsed = parseOpaqueToken(refreshToken);
  if (!parsed) {
    throw new AppError("Invalid refresh token", 401);
  }

  const tenantDb = await getTenantDb(parsed.organizationId);
  const session = await tenantDb.userSession.findUnique({ where: { id: parsed.entityId } });
  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    throw new AppError("Invalid or expired refresh token", 401);
  }

  if (!safeCompare(sha256(refreshToken), session.refreshTokenHash)) {
    throw new AppError("Invalid refresh token", 401);
  }

  await assertOrganizationNotSuspended(parsed.organizationId);

  await tenantDb.userSession.update({
    where: { id: session.id },
    data: { revokedAt: new Date() },
  });

  return issueTokens(parsed.organizationId, session.userId, {
    userAgent: meta.userAgent ?? session.userAgent ?? undefined,
    ip: meta.ip ?? session.ipAddress ?? undefined,
  });
}

async function logout(refreshToken: string) {
  const parsed = parseOpaqueToken(refreshToken);
  if (!parsed) return;

  const tenantDb = await getTenantDb(parsed.organizationId);
  await tenantDb.userSession.updateMany({
    where: { id: parsed.entityId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// GET /auth/me returns organizationName instead of the raw organizationId
// the shared User shape carries elsewhere — the organization's name lives
// in controlDb, not the tenant db, so it can't just be a select field.
async function getMe(userId: string, organizationId: string) {
  const user = await userService.findById(userId, organizationId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  const organization = await controlDb.organization.findFirst({
    where: { id: organizationId, deletedAt: null },
    select: { name: true },
  });

  const { organizationId: _organizationId, ...rest } = user;
  return { ...rest, organizationName: organization?.name ?? null };
}

export const authService = {
  register,
  verifyOtp,
  resendVerificationOtp,
  forgotPassword,
  resetPassword,
  login,
  refresh,
  logout,
  getMe,
  issueTokens,
  setUpOrganization,
  sanitizeUser,
};
