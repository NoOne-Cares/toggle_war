import { PrismaClient as TenantPrismaClient } from "@/generated/tenant-client";
import { SYSTEM_ROLES, DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";

const PERMISSIONS = [
  { code: "patients.read", label: "View patients" },
  { code: "patients.write", label: "Create/edit patients" },
  { code: "billing.view_revenue", label: "View revenue reports" },
  { code: "users.manage", label: "Manage organization users" },
];

// Called once per newly-registered organization, against whichever tenant
// database it's using (shared or dedicated — same call either way). The
// permission catalog is a small fixed global list, safe to upsert even when
// many orgs share one database; roles are created scoped to this org.
export async function seedOrganizationRoles(tenantDb: TenantPrismaClient, organizationId: string) {
  for (const permission of PERMISSIONS) {
    await tenantDb.permission.upsert({
      where: { code: permission.code },
      update: { label: permission.label },
      create: permission,
    });
  }

  const roleIdByName = new Map<string, string>();
  for (const name of SYSTEM_ROLES) {
    const role = await tenantDb.role.create({ data: { organizationId, name, isSystem: true } });
    roleIdByName.set(name, role.id);
  }

  const adminRoleId = roleIdByName.get(DEFAULT_ADMIN_ROLE)!;
  const allPermissions = await tenantDb.permission.findMany();

  for (const permission of allPermissions) {
    await tenantDb.rolePermission.create({
      data: { roleId: adminRoleId, permissionId: permission.id },
    });
  }

  return roleIdByName;
}
