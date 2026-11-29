import { Prisma, PrismaClient as ControlPrismaClient } from "@/generated/control-client";
import { controlDb } from "@/lib/control-prisma";
import { getRequestContext } from "@/lib/request-context";
import { AuditChanges, diff, toJson } from "./audit.util";

type ControlDbOrTx = ControlPrismaClient | Prisma.TransactionClient;

export interface PlatformAuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  targetOrganizationId?: string | null;
  // Defaults to the authenticated super-admin of the current request.
  superAdminId?: string | null;
  changes?: AuditChanges | null;
  metadata?: Record<string, unknown>;
}

async function record(entry: PlatformAuditEntry, db: ControlDbOrTx = controlDb): Promise<void> {
  const context = getRequestContext();

  await db.platformAuditLog.create({
    data: {
      superAdminId: entry.superAdminId !== undefined ? entry.superAdminId : (context.superAdminId ?? null),
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      targetOrganizationId: entry.targetOrganizationId ?? null,
      changes: entry.changes ? (toJson(entry.changes) as Prisma.InputJsonObject) : Prisma.JsonNull,
      metadata: entry.metadata ? (toJson(entry.metadata) as Prisma.InputJsonObject) : Prisma.JsonNull,
      ipAddress: context.ip ?? null,
      userAgent: context.userAgent ?? null,
    },
  });
}

export const platformAuditService = { record, diff };
