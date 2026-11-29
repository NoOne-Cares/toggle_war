import { controlDb } from "@/lib/control-prisma";
import { cache, cacheKeys } from "@/lib/cache";
import { AppError } from "@/middlewares/error-handler";
import { sanitizeOrganization } from "@/modules/organization/organization.util";
import { getTenantDb } from "@/lib/tenant-db";
import { auditService } from "@/modules/audit/audit.service";

const AUDITED_FIELDS = [
  "name",
  "addressLine1",
  "addressLine2",
  "city",
  "state",
  "postalCode",
  "contactNumbers",
  "openingTime",
  "closingTime",
  "timezone",
] as const;

async function getMyOrganization(organizationId: string) {
  const organization = await controlDb.organization.findFirst({
    where: { id: organizationId, deletedAt: null },
    include: { plan: true },
  });
  if (!organization) {
    throw new AppError("Organization not found", 404);
  }
  return sanitizeOrganization(organization);
}

interface UpdateDetailsInput {
  name?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  contactNumbers?: string[];
  openingTime?: string;
  closingTime?: string;
  timezone?: string;
}

async function updateDetails(organizationId: string, input: UpdateDetailsInput) {
  const existing = await controlDb.organization.findFirst({
    where: { id: organizationId, deletedAt: null },
  });
  if (!existing) {
    throw new AppError("Organization not found", 404);
  }

  // Only one of openingTime/closingTime may be given in a request — cross-
  // validate the pair against whichever one wasn't, since the schema-level
  // check (organization.validation.ts) can only compare two fields it both
  // received.
  if (input.openingTime !== undefined || input.closingTime !== undefined) {
    const openingTime = input.openingTime ?? existing.openingTime;
    const closingTime = input.closingTime ?? existing.closingTime;
    if (openingTime >= closingTime) {
      throw new AppError("openingTime must be before closingTime", 400);
    }
  }

  const organization = await controlDb.organization.update({
    where: { id: organizationId },
    data: input,
    include: { plan: true },
  });
  await cache.del(cacheKeys.orgSchedule(organizationId));

  // The org row lives in the control DB but this is a clinic-side event, so
  // it goes in the tenant audit log — written after the update since the two
  // databases can't share a transaction.
  const changes = auditService.diff(existing, input, AUDITED_FIELDS);
  if (changes) {
    await auditService.record(await getTenantDb(organizationId), {
      organizationId,
      action: "organization.update",
      entityType: "organization",
      entityId: organizationId,
      changes,
    });
  }

  return sanitizeOrganization(organization);
}

export const organizationService = {
  getMyOrganization,
  updateDetails,
};
