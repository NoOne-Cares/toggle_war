import { OrganizationStatus } from "@/generated/control-client";
import { controlDb } from "@/lib/control-prisma";
import { getTenantDb, invalidateOrganizationSlug } from "@/lib/tenant-db";
import { AppError } from "@/middlewares/error-handler";
import { sanitizeOrganization } from "@/modules/organization/organization.util";
import { platformAuditService } from "@/modules/audit/platform-audit.service";
import { entitlementService } from "@/modules/subscription/entitlement.service";
import { subscriptionService } from "@/modules/subscription/subscription.service";
import { DAY_MS } from "@/modules/subscription/subscription.constants";

// How long an org cancelled by a super-admin is kept before it's wiped.
const ADMIN_CANCEL_RETENTION_DAYS = 30;

async function listOrganizations() {
  const organizations = await controlDb.organization.findMany({
    where: { deletedAt: null },
    include: { plan: true },
    orderBy: { createdAt: "desc" },
  });
  return organizations.map(sanitizeOrganization);
}

async function getOrganization(id: string) {
  const organization = await controlDb.organization.findFirst({
    where: { id, deletedAt: null },
    include: { plan: true },
  });
  return organization ? sanitizeOrganization(organization) : null;
}

// Tracks cancelledAt/purgeAfter alongside status: cancelling sets purgeAfter
// 30 days out; any other status clears both. Nothing deletes data
// automatically any more — purgeAfter only records when the org became
// eligible for a wipe (see src/lib/tenant-purge.ts for the manual helper).
async function updateOrganizationStatus(id: string, status: OrganizationStatus) {
  const organization = await controlDb.$transaction(async (tx) => {
    const before = await tx.organization.findUnique({ where: { id }, select: { status: true } });
    const updated = await tx.organization.update({
      where: { id },
      data: {
        status,
        cancelledAt: status === "cancelled" ? new Date() : null,
        purgeAfter: status === "cancelled" ? new Date(Date.now() + ADMIN_CANCEL_RETENTION_DAYS * DAY_MS) : null,
      },
      include: { plan: true },
    });
    await platformAuditService.record(
      {
        action: "organization.status_change",
        entityType: "organization",
        entityId: id,
        targetOrganizationId: id,
        changes: { status: { from: before?.status ?? null, to: status } },
      },
      tx,
    );
    return updated;
  });
  await entitlementService.invalidate(id);
  return sanitizeOrganization(organization);
}

async function softDeleteOrganization(id: string) {
  const organization = await controlDb.$transaction(async (tx) => {
    const deleted = await tx.organization.update({ where: { id }, data: { deletedAt: new Date() } });
    await platformAuditService.record(
      {
        action: "organization.delete",
        entityType: "organization",
        entityId: id,
        targetOrganizationId: id,
        metadata: { name: deleted.name, slug: deleted.slug },
      },
      tx,
    );
    return deleted;
  });
  await entitlementService.invalidate(id);
  await invalidateOrganizationSlug(organization.slug);
  return sanitizeOrganization(organization);
}

async function listUsersInOrganization(organizationId: string) {
  const tenantDb = await getTenantDb(organizationId);
  return tenantDb.user.findMany({
    where: { organizationId, deletedAt: null },
    select: {
      id: true,
      organizationId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });
}

async function listPlans() {
  return controlDb.plan.findMany({
    where: { isActive: true },
    orderBy: { priceMonthly: "asc" },
  });
}

// Manual plan grant (comp, enterprise deal, bank transfer) — see
// subscriptionService.assignManualPlan. paidThrough omitted = never expires.
async function assignPlan(organizationId: string, planId: string, paidThrough: Date | null = null) {
  const organization = await controlDb.$transaction(async (tx) => {
    const before = await tx.organization.findUnique({ where: { id: organizationId }, include: { plan: true } });
    const updated = await subscriptionService.assignManualPlan(tx, organizationId, planId, paidThrough);
    await platformAuditService.record(
      {
        action: "organization.plan_assign",
        entityType: "organization",
        entityId: organizationId,
        targetOrganizationId: organizationId,
        changes: { plan: { from: before?.plan?.name ?? null, to: updated.plan?.name ?? null } },
        metadata: { paidThrough },
      },
      tx,
    );
    return updated;
  });
  await entitlementService.invalidate(organizationId);
  return sanitizeOrganization(organization);
}

// Pushes the free trial out by `days` from whichever is later, now or the
// current end — and cancels a scheduled wipe.
async function extendTrial(organizationId: string, days: number) {
  const organization = await controlDb.$transaction(async (tx) => {
    const before = await tx.organization.findUniqueOrThrow({ where: { id: organizationId } });
    const base = before.trialEndsAt && before.trialEndsAt > new Date() ? before.trialEndsAt : new Date();
    const trialEndsAt = new Date(base.getTime() + days * DAY_MS);
    const updated = await tx.organization.update({
      where: { id: organizationId },
      data: { trialEndsAt, purgeAfter: null },
      include: { plan: true },
    });
    await platformAuditService.record(
      {
        action: "organization.trial_extend",
        entityType: "organization",
        entityId: organizationId,
        targetOrganizationId: organizationId,
        changes: { trialEndsAt: { from: before.trialEndsAt, to: trialEndsAt } },
      },
      tx,
    );
    return updated;
  });
  await entitlementService.invalidate(organizationId);
  return sanitizeOrganization(organization);
}

// Moves an org to a different price book. Affects future checkouts only —
// a running subscription keeps the price it was bought at.
async function setPricingRegion(organizationId: string, regionCode: string) {
  const region = await controlDb.pricingRegion.findUnique({ where: { code: regionCode } });
  if (!region) throw new AppError("Pricing region not found", 404);

  const organization = await controlDb.$transaction(async (tx) => {
    const before = await tx.organization.findUniqueOrThrow({
      where: { id: organizationId },
      include: { pricingRegion: true },
    });
    const updated = await tx.organization.update({
      where: { id: organizationId },
      data: { pricingRegionId: region.id },
      include: { plan: true },
    });
    await platformAuditService.record(
      {
        action: "organization.region_change",
        entityType: "organization",
        entityId: organizationId,
        targetOrganizationId: organizationId,
        changes: { pricingRegion: { from: before.pricingRegion?.code ?? null, to: region.code } },
      },
      tx,
    );
    return updated;
  });
  return sanitizeOrganization(organization);
}

export const adminService = {
  listOrganizations,
  getOrganization,
  updateOrganizationStatus,
  softDeleteOrganization,
  listUsersInOrganization,
  listPlans,
  assignPlan,
  extendTrial,
  setPricingRegion,
};
