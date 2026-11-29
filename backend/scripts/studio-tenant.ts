// Opens Prisma Studio against one specific organization's tenant database
// (shared or dedicated — whichever Organization.databaseUrl currently points
// to). Usage:
//   npm run studio:tenant -- --slug=bright-smile

import { spawn } from "node:child_process";
import { controlDb } from "@/lib/control-prisma";

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found?.slice(prefix.length);
}

async function main() {
  const slug = arg("slug");
  if (!slug) {
    console.error("Usage: npm run studio:tenant -- --slug=<organization-slug>");
    process.exit(1);
  }

  const organization = await controlDb.organization.findUnique({ where: { slug } });
  if (!organization) {
    console.error(`No organization found with slug "${slug}"`);
    process.exit(1);
  }

  console.log(
    `Opening Studio for "${slug}" — ${organization.dedicatedDatabaseName ?? "shared tenant database"}`,
  );

  await controlDb.$disconnect();

  const child = spawn("npx prisma studio --schema=prisma/tenant/schema.prisma", {
    stdio: "inherit",
    shell: true,
    env: { ...process.env, TENANT_TEMPLATE_DATABASE_URL: organization.databaseUrl },
  });

  child.on("exit", (code) => process.exit(code ?? 0));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
