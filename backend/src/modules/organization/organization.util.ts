import { Organization, Plan } from "@/generated/control-client";

type OrganizationWithMaybePlan = Organization & { plan?: Plan | null };

// databaseUrl is a credential — never return it from any API response.
// storageUsedBytes/extraStorageBytes (and plan.storageLimitBytes, when the
// plan relation is included) are BigInt, which JSON.stringify can't handle
// natively (res.json() would throw) — stringify them explicitly instead.
export function sanitizeOrganization<T extends OrganizationWithMaybePlan>(organization: T) {
  const { databaseUrl: _databaseUrl, plan, ...rest } = organization;
  return {
    ...rest,
    storageUsedBytes: rest.storageUsedBytes.toString(),
    extraStorageBytes: rest.extraStorageBytes.toString(),
    ...(plan !== undefined && {
      plan: plan ? { ...plan, storageLimitBytes: plan.storageLimitBytes?.toString() ?? null } : null,
    }),
  };
}
