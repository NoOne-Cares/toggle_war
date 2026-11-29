import { getTenantDb } from "@/lib/tenant-db";
import { controlDb } from "@/lib/control-prisma";
import { redis } from "@/lib/redis";
import { seedOrganizationLabItems } from "@/modules/lab/lab.seed";

// One-off backfill — new organizations get the starter lab item catalog at
// registration (auth.service.ts), but orgs registered before the lab module
// existed need it seeded once. Idempotent: skips any item name an org
// already has, so it never overwrites an org's own edits or prices.
async function main() {
  const organizations = await controlDb.organization.findMany({ select: { id: true, name: true } });

  let seededOrgs = 0;
  for (const organization of organizations) {
    try {
      const tenantDb = await getTenantDb(organization.id);
      const count = await seedOrganizationLabItems(tenantDb, organization.id);
      console.log(`${organization.name}: added ${count} lab item(s).`);
      seededOrgs++;
    } catch (err) {
      // Same as seed-clinical-catalog: an org can point at a since-dropped
      // database — skip it rather than aborting the whole run.
      if (err instanceof Error && /does not exist/i.test(err.message)) {
        console.warn(`  Skipped ${organization.name}: database does not exist.`);
        continue;
      }
      throw err;
    }
  }

  console.log(`Done. Seeded lab items for ${seededOrgs} of ${organizations.length} organization(s).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    redis.disconnect();
    return controlDb.$disconnect();
  });
