// Moves one organization off the shared tenant database onto its own
// dedicated database. No application code changes are needed for this —
// every query already resolves its tenant database dynamically through
// Organization.databaseUrl (see src/lib/tenant-db.ts); this script just
// changes what that field points to, after copying the org's rows over.
//
// Usage: npm run separate-tenant-database -- --slug=bright-smile

import { PrismaClient as TenantPrismaClient } from "@/generated/tenant-client";
import { controlDb } from "@/lib/control-prisma";
import { getTenantDb } from "@/lib/tenant-db";
import { redis } from "@/lib/redis";
import { entitlementService } from "@/modules/subscription/entitlement.service";
import { FEATURES } from "@/modules/subscription/subscription.constants";
import {
  generateTenantDatabaseName,
  buildTenantDatabaseUrl,
  createTenantDatabase,
  applyTenantMigrations,
} from "@/lib/tenant-provisioning";

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found?.slice(prefix.length);
}

async function main() {
  const slug = arg("slug");
  if (!slug) {
    console.error("Usage: npm run separate-tenant-database -- --slug=<organization-slug>");
    process.exit(1);
  }

  const organization = await controlDb.organization.findUnique({ where: { slug } });
  if (!organization) {
    console.error(`No organization found with slug "${slug}"`);
    process.exit(1);
  }
  if (organization.dedicatedDatabaseName) {
    console.error(`Organization "${slug}" already has its own database: ${organization.dedicatedDatabaseName}`);
    process.exit(1);
  }
  // A dedicated database is a Pro+ feature. Pass --force to override (e.g.
  // an enterprise deal on a manual plan that doesn't list the feature).
  const entitlements = await entitlementService.getFresh(organization.id);
  if (!entitlementService.hasFeature(entitlements, FEATURES.dedicatedDb) && !process.argv.includes("--force")) {
    console.error(`Organization "${slug}" is on ${entitlements.planName ?? "no plan"}, which doesn't include a dedicated database (Pro+). Use --force to override.`);
    process.exit(1);
  }

  const sourceDb = await getTenantDb(organization.id);

  console.log("Provisioning dedicated database...");
  const databaseName = generateTenantDatabaseName();
  const databaseUrl = buildTenantDatabaseUrl(databaseName);
  await createTenantDatabase(databaseName);
  await applyTenantMigrations(databaseUrl);

  const destDb = new TenantPrismaClient({ datasources: { db: { url: databaseUrl } } });

  console.log("Copying organization's rows...");
  const orgFilter = { organizationId: organization.id };

  const roles = await sourceDb.role.findMany({ where: orgFilter });
  const roleIds = roles.map((r) => r.id);

  const rolePermissions = await sourceDb.rolePermission.findMany({ where: { roleId: { in: roleIds } } });
  const permissionIds = [...new Set(rolePermissions.map((rp) => rp.permissionId))];
  const permissions = await sourceDb.permission.findMany({ where: { id: { in: permissionIds } } });

  const users = await sourceDb.user.findMany({ where: orgFilter });
  const userIds = users.map((u) => u.id);

  const userRoles = await sourceDb.userRole.findMany({ where: { userId: { in: userIds } } });
  const invites = await sourceDb.invite.findMany({ where: orgFilter });

  // Preserve original primary keys — the destination is brand new and empty,
  // so there's no collision risk, and it keeps every foreign key intact.
  if (permissions.length) await destDb.permission.createMany({ data: permissions, skipDuplicates: true });
  if (roles.length) await destDb.role.createMany({ data: roles });
  if (rolePermissions.length) await destDb.rolePermission.createMany({ data: rolePermissions });
  if (users.length) await destDb.user.createMany({ data: users });
  if (userRoles.length) await destDb.userRole.createMany({ data: userRoles });
  if (invites.length) await destDb.invite.createMany({ data: invites });

  console.log(
    `Copied ${roles.length} roles, ${users.length} users, ${userRoles.length} role assignments, ${invites.length} invites.`,
  );
  console.log("Note: active sessions are not carried over — affected users will need to log in again.");

  console.log("Repointing organization to its new database...");
  await controlDb.organization.update({
    where: { id: organization.id },
    data: { databaseUrl, dedicatedDatabaseName: databaseName },
  });

  console.log("Cleaning up rows in the shared database...");
  await sourceDb.invite.deleteMany({ where: orgFilter });
  await sourceDb.user.deleteMany({ where: orgFilter }); // cascades sessions + user_roles
  await sourceDb.role.deleteMany({ where: orgFilter }); // cascades role_permissions

  await destDb.$disconnect();
  await controlDb.$disconnect();
  redis.disconnect();

  console.log(`Done. "${slug}" now runs on its own database (${databaseName}).`);
  console.log("Restart any running server processes so they stop using the cached shared-DB connection for this org.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
