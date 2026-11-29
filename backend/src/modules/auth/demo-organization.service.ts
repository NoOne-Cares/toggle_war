// Throwaway organizations for the instant demo. They are marked in
// organizations.settings (which no tenant API can write) and carry a reserved
// slug prefix; both must match before one is ever deleted.
import { controlDb } from "@/lib/control-prisma";
import { cacheTenantDb, invalidateOrganizationSlug, invalidateTenantDb } from "@/lib/tenant-db";
import { env } from "@/config/env";
import { generateOpaqueToken, passwordHash } from "@/lib/hash";
import { purgeTenantData } from "@/lib/tenant-purge";
import { auditService } from "@/modules/audit/audit.service";
import { authService } from "@/modules/auth/auth.service";
import { subscriptionService } from "@/modules/subscription/subscription.service";
import { entitlementService } from "@/modules/subscription/entitlement.service";

const SLUG_PREFIX = "demo-try-";

const isMarked = (organization: { slug: string; settings: unknown }) =>
  organization.slug.startsWith(SLUG_PREFIX) &&
  (organization.settings as { demo?: unknown } | null)?.demo === true;

async function create() {
  const suffix = generateOpaqueToken().replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 12);
  const slug = `${SLUG_PREFIX}${suffix}`;
  const trialFields = await subscriptionService.trialFieldsForNewOrganization("IN");

  const organization = await controlDb.organization.create({
    data: {
      name: "Demo Dental",
      slug,
      countryCode: "IN",
      addressLine1: "Demo clinic",
      city: "Pune",
      state: "Maharashtra",
      postalCode: "411001",
      clinicRegistrationNumber: slug.toUpperCase(),
      contactNumbers: ["+910000000000"],
      databaseUrl: env.defaultTenantDatabaseUrl,
      ownerVerified: true,
      settings: { demo: true },
      ...trialFields,
    },
  });

  // Nobody learns this password: the visitor gets a session directly, and the
  // address is unroutable, so the account can't be signed in to or reset.
  const { user, roles } = await authService.setUpOrganization(organization, {
    firstName: "Demo",
    lastName: "Dentist",
    email: `owner@${slug}.invalid`,
    passwordHash: await passwordHash.hash(generateOpaqueToken()),
    status: "active",
    doctor: { department: "General Dentistry", registrationNumber: "DEMO", colorCode: "#0d9488" },
  });

  const tenantDb = cacheTenantDb(organization.id, organization.databaseUrl);
  await auditService.record(tenantDb, {
    organizationId: organization.id,
    action: "organization.demo_create",
    entityType: "organization",
    entityId: organization.id,
    actorId: null,
  });

  return { organization, user: authService.sanitizeUser(user, roles), userId: user.id };
}

// Organizations never change from real to demo, so the answer can be kept.
const known = new Map<string, boolean>();
const MAX_KNOWN = 10_000;

async function isDemo(organizationId: string): Promise<boolean> {
  const cached = known.get(organizationId);
  if (cached !== undefined) return cached;
  const organization = await controlDb.organization.findUnique({
    where: { id: organizationId },
    select: { slug: true, settings: true },
  });
  const demo = organization !== null && isMarked(organization);
  if (known.size >= MAX_KNOWN) known.clear();
  known.set(organizationId, demo);
  return demo;
}

const demoWhere = { slug: { startsWith: SLUG_PREFIX }, settings: { path: ["demo"], equals: true } };

const count = () => controlDb.organization.count({ where: demoWhere });

async function listCreatedBefore(cutoff: Date): Promise<string[]> {
  const organizations = await controlDb.organization.findMany({
    where: { ...demoWhere, createdAt: { lt: cutoff } },
    select: { id: true },
  });
  return organizations.map((o) => o.id);
}

/** Deletes a demo organization and all its data. Refuses anything else. */
async function remove(organizationId: string): Promise<void> {
  const organization = await controlDb.organization.findUnique({ where: { id: organizationId } });
  if (!organization) return;
  if (!isMarked(organization)) {
    throw new Error(`Refusing to delete ${organization.slug}: it is not a demo organization`);
  }
  await purgeTenantData(cacheTenantDb(organization.id, organization.databaseUrl), organization.id);
  await controlDb.organization.delete({ where: { id: organization.id } });
  known.delete(organization.id);
  invalidateTenantDb(organization.id);
  await invalidateOrganizationSlug(organization.slug);
  await entitlementService.invalidate(organization.id);
}

export const demoOrganizationService = { create, isDemo, count, listCreatedBefore, remove };
