import { controlDb } from "@/lib/control-prisma";
import { AppError } from "@/middlewares/error-handler";
import { entitlementService } from "@/modules/subscription/entitlement.service";
import { SUBSCRIPTION_ERRORS } from "@/modules/subscription/subscription.constants";

function formatBytes(bytes: bigint): string {
  const mb = Number(bytes) / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(2)} MB`;
}

// The limit is plan + manual grant + paid storage add-ons still in force
// (entitlement.service.ts); null means unlimited. An org with no plan gets
// a limit of 0. When an add-on lapses or the org downgrades, only new
// uploads are refused — nothing already stored is deleted.
export async function checkStorageQuota(organizationId: string, additionalBytes: number): Promise<void> {
  const [organization, entitlements] = await Promise.all([
    controlDb.organization.findUnique({ where: { id: organizationId }, select: { storageUsedBytes: true } }),
    entitlementService.get(organizationId),
  ]);
  if (!organization) {
    throw new AppError("Organization not found", 404);
  }

  const limit = entitlements.limits.storageBytes;
  if (limit === null) return;

  const projected = organization.storageUsedBytes + BigInt(additionalBytes);
  if (projected > limit) {
    throw new AppError(
      `Storage limit exceeded (${formatBytes(limit)} limit, ${formatBytes(organization.storageUsedBytes)} used). ` +
        "Upgrade your plan or purchase additional storage.",
      402,
      { code: SUBSCRIPTION_ERRORS.storageExceeded },
    );
  }
}

// Atomic increment/decrement (pass a negative delta to decrement) — avoids
// the read-then-write race a plain findUnique+update would have under
// concurrent uploads.
export async function adjustStorageUsage(organizationId: string, deltaBytes: number): Promise<void> {
  await controlDb.organization.update({
    where: { id: organizationId },
    data: { storageUsedBytes: { increment: BigInt(deltaBytes) } },
  });
}

// Object keys are always "organizations/<organizationId>/...", so the
// compression worker (which only knows the key) can recover which org's
// usage to adjust without a second lookup table.
export function organizationIdFromKey(key: string): string | null {
  const match = /^organizations\/([^/]+)\//.exec(key);
  return match ? match[1] : null;
}
