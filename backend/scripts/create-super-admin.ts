import { controlDb } from "@/lib/control-prisma";
import { passwordHash } from "@/lib/hash";

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found?.slice(prefix.length);
}

async function main() {
  const email = arg("email");
  const password = arg("password");
  const fullName = arg("name") ?? "Super Admin";

  if (!email || !password) {
    console.error(
      "Usage: npm run create-super-admin -- --email=you@example.com --password=... [--name=\"Full Name\"]",
    );
    process.exit(1);
  }

  const existing = await controlDb.superAdmin.findUnique({ where: { email } });
  if (existing) {
    console.error(`Super admin with email ${email} already exists.`);
    process.exit(1);
  }

  const admin = await controlDb.superAdmin.create({
    data: {
      email,
      fullName,
      passwordHash: await passwordHash.hash(password),
    },
  });

  console.log(`Created super admin ${admin.email} (${admin.id})`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => controlDb.$disconnect());
