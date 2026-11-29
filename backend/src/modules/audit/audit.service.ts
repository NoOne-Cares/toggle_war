import { AuditActorType, Prisma, PrismaClient as TenantPrismaClient } from "@/generated/tenant-client";
import { getRequestContext } from "@/lib/request-context";
import { AuditChanges, diff, toJson } from "./audit.util";

type TenantDbOrTx = TenantPrismaClient | Prisma.TransactionClient;

export interface AuditEntry {
  organizationId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  patientId?: string | null;
  // Defaults to the authenticated user of the current request.
  actorId?: string | null;
  actorType?: AuditActorType;
  changes?: AuditChanges | null;
  metadata?: Record<string, unknown>;
}

// Pass the transaction client when the change itself runs in one, so the
// change and its audit row commit (or roll back) together. Returns the
// unawaited Prisma promise so it can also go in an array-form $transaction.
function record(db: TenantDbOrTx, entry: AuditEntry) {
  const context = getRequestContext();
  const actorId = entry.actorId !== undefined ? entry.actorId : (context.userId ?? null);

  return db.auditLog.create({
    select: { id: true },
    data: {
      organizationId: entry.organizationId,
      actorId,
      actorType: entry.actorType ?? (actorId ? "user" : "system"),
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      patientId: entry.patientId ?? null,
      changes: entry.changes ? (toJson(entry.changes) as Prisma.InputJsonObject) : Prisma.JsonNull,
      metadata: entry.metadata ? (toJson(entry.metadata) as Prisma.InputJsonObject) : Prisma.JsonNull,
      ipAddress: context.ip ?? null,
      userAgent: context.userAgent ?? null,
    },
  });
}

export const auditService = { record, diff };
