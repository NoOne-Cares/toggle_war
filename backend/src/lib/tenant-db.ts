import { PrismaClient as TenantPrismaClient } from "@/generated/tenant-client";
import { controlDb } from "@/lib/control-prisma";
import { AppError } from "@/middlewares/error-handler";
import { cache, cacheKeys } from "@/lib/cache";

// One PrismaClient (and so one connection pool) per tenant DATABASE, kept
// alive for the life of the process. Many organizations share a database, so
// clients are keyed by URL: keying them by organization opened a new pool for
// every organization and ran Postgres out of connections. organizationId ->
// databaseUrl rarely (never, today) changes once provisioned, so a simple
// indefinite in-memory cache is fine.
const clientsByUrl = new Map<string, TenantPrismaClient>();
const urlByOrgId = new Map<string, string>();

function clientFor(databaseUrl: string): TenantPrismaClient {
  let client = clientsByUrl.get(databaseUrl);
  if (!client) {
    client = new TenantPrismaClient({ datasources: { db: { url: databaseUrl } } });
    clientsByUrl.set(databaseUrl, client);
  }
  return client;
}

export async function getTenantDb(organizationId: string): Promise<TenantPrismaClient> {
  const cachedUrl = urlByOrgId.get(organizationId);
  if (cachedUrl) return clientFor(cachedUrl);

  const organization = await controlDb.organization.findUnique({ where: { id: organizationId } });
  if (!organization) {
    throw new AppError("Organization not found", 404);
  }

  urlByOrgId.set(organizationId, organization.databaseUrl);
  return clientFor(organization.databaseUrl);
}

export function cacheTenantDb(organizationId: string, databaseUrl: string): TenantPrismaClient {
  urlByOrgId.set(organizationId, databaseUrl);
  return clientFor(databaseUrl);
}

// Call after repointing an org's databaseUrl (e.g. after separating it onto
// its own database) so this process picks up the change immediately instead
// of continuing to use the old database. The old database's client stays
// open for the other organizations on it.
export function invalidateTenantDb(organizationId: string): void {
  urlByOrgId.delete(organizationId);
}

const ORG_BY_SLUG_TTL_SECONDS = 300;

// Login/OTP routes resolve the org from its slug on every call. Only the
// fields those flows need are cached; invalidate via invalidateOrganizationSlug
// wherever deletedAt / ownerVerified change or the org is removed.
export async function getOrganizationBySlug(
  slug: string,
): Promise<{ id: string; slug: string; deletedAt: Date | string | null; ownerVerified: boolean } | null> {
  return cache.getOrSet(cacheKeys.orgBySlug(slug), ORG_BY_SLUG_TTL_SECONDS, () =>
    controlDb.organization.findUnique({
      where: { slug },
      select: { id: true, slug: true, deletedAt: true, ownerVerified: true },
    }),
  );
}

export async function invalidateOrganizationSlug(slug: string): Promise<void> {
  await cache.del(cacheKeys.orgBySlug(slug));
}
