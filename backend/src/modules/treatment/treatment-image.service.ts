import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient, TreatmentImageKind, TreatmentImageStage } from "@/generated/tenant-client";
import { getTenantDb } from "@/lib/tenant-db";
import { logger } from "@/lib/logger";
import { deleteObject, uploadBuffer } from "@/lib/cloudinary";
import { adjustStorageUsage, checkStorageQuota } from "@/lib/storage-quota";
import { AppError } from "@/middlewares/error-handler";
import { rethrowAsAppError } from "@/lib/prisma-errors";
import { CLINIC_ADMIN_ROLE, DEFAULT_ADMIN_ROLE } from "@/modules/auth/roles.constants";
import { imageCompressQueue } from "@/queues/jobs/image-compress.job";
import { auditService } from "@/modules/audit/audit.service";

// Diagnostic images keep their full resolution; the compress worker would
// downscale them to 1600px JPEG.
const UNCOMPRESSED_KINDS: TreatmentImageKind[] = ["xray", "scan"];

export const treatmentImageSelect = {
  id: true,
  treatmentPlanItemId: true,
  patientId: true,
  kind: true,
  stage: true,
  caption: true,
  takenAt: true,
  url: true,
  sizeBytes: true,
  uploadedAt: true,
  uploadedBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.TreatmentItemImageSelect;

export interface Viewer {
  userId: string;
  roles: string[];
}

interface ImageMetadata {
  kind?: TreatmentImageKind;
  stage?: TreatmentImageStage | null;
  caption?: string | null;
  takenAt?: Date | null;
}

async function findItemOrThrow(tenantDb: PrismaClient, organizationId: string, itemId: string) {
  const item = await tenantDb.treatmentPlanItem.findFirst({
    where: { id: itemId, organizationId },
    select: { id: true, treatmentPlan: { select: { patientId: true } } },
  });
  if (!item) {
    throw new AppError("Treatment plan item not found", 404);
  }
  return { id: item.id, patientId: item.treatmentPlan.patientId };
}

async function findImageOrThrow(tenantDb: PrismaClient, organizationId: string, itemId: string, imageId: string) {
  const image = await tenantDb.treatmentItemImage.findFirst({
    where: { id: imageId, organizationId, treatmentPlanItemId: itemId, deletedAt: null },
  });
  if (!image) {
    throw new AppError("Image not found on this treatment plan item", 404);
  }
  return image;
}

async function discardUploads(keys: string[]) {
  await Promise.all(
    keys.map((key) =>
      deleteObject(key).catch((err) => logger.warn(`Failed to clean up treatment image ${key}: ${err.message}`)),
    ),
  );
}

// Files go to storage first (in parallel), then one transaction records them
// all. Any failure along the way removes whatever already reached storage, so
// a failed request never leaves orphaned files or charged quota behind.
async function uploadImages(
  organizationId: string,
  itemId: string,
  uploader: Viewer,
  files: Express.Multer.File[],
  metadata: ImageMetadata,
) {
  if (files.length === 0) {
    throw new AppError("Attach at least one image in the `images` field", 400);
  }

  const tenantDb = await getTenantDb(organizationId);
  const item = await findItemOrThrow(tenantDb, organizationId, itemId);
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  await checkStorageQuota(organizationId, totalBytes);

  const results = await Promise.allSettled(
    files.map(async (file) => {
      const key = `organizations/${organizationId}/treatment-images/${item.patientId}/${randomUUID()}`;
      const url = await uploadBuffer(key, file.buffer, file.mimetype);
      return { key, url, sizeBytes: file.size };
    }),
  );
  const uploaded = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const failure = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failure) {
    await discardUploads(uploaded.map((u) => u.key));
    throw failure.reason;
  }

  const kind = metadata.kind ?? "photo";
  let images;
  try {
    images = await tenantDb.$transaction(
      uploaded.map((u) =>
        tenantDb.treatmentItemImage.create({
          data: {
            organizationId,
            treatmentPlanItemId: item.id,
            patientId: item.patientId,
            kind,
            stage: metadata.stage ?? undefined,
            caption: metadata.caption ?? undefined,
            takenAt: metadata.takenAt ?? undefined,
            url: u.url,
            storageKey: u.key,
            sizeBytes: u.sizeBytes,
            uploadedById: uploader.userId,
          },
          select: treatmentImageSelect,
        }),
      ),
    );
  } catch (err) {
    await discardUploads(uploaded.map((u) => u.key));
    rethrowAsAppError(err);
  }

  await adjustStorageUsage(organizationId, totalBytes);
  if (!UNCOMPRESSED_KINDS.includes(kind)) {
    await Promise.all(uploaded.map((u) => imageCompressQueue.add("compress", { key: u.key })));
  }
  return images;
}

async function listItemImages(organizationId: string, itemId: string) {
  const tenantDb = await getTenantDb(organizationId);
  await findItemOrThrow(tenantDb, organizationId, itemId);
  return tenantDb.treatmentItemImage.findMany({
    where: { organizationId, treatmentPlanItemId: itemId, deletedAt: null },
    select: treatmentImageSelect,
    orderBy: { uploadedAt: "asc" },
  });
}

async function listPlanImages(organizationId: string, planId: string) {
  const tenantDb = await getTenantDb(organizationId);
  const plan = await tenantDb.treatmentPlan.findFirst({ where: { id: planId, organizationId }, select: { id: true } });
  if (!plan) {
    throw new AppError("Treatment plan not found", 404);
  }
  return tenantDb.treatmentItemImage.findMany({
    where: { organizationId, deletedAt: null, treatmentPlanItem: { treatmentPlanId: planId } },
    select: treatmentImageSelect,
    orderBy: { uploadedAt: "asc" },
  });
}

async function updateImage(organizationId: string, itemId: string, imageId: string, metadata: ImageMetadata) {
  const tenantDb = await getTenantDb(organizationId);
  await findImageOrThrow(tenantDb, organizationId, itemId, imageId);
  return tenantDb.treatmentItemImage.update({
    where: { id: imageId },
    data: metadata,
    select: treatmentImageSelect,
  });
}

// Only the uploader or an admin may remove a clinical image. The row is kept
// as a tombstone (who removed it, when); the stored file is deleted.
async function deleteImage(organizationId: string, itemId: string, imageId: string, viewer: Viewer) {
  const tenantDb = await getTenantDb(organizationId);
  const image = await findImageOrThrow(tenantDb, organizationId, itemId, imageId);
  const isAdmin = viewer.roles.some((role) => role === DEFAULT_ADMIN_ROLE || role === CLINIC_ADMIN_ROLE);
  if (!isAdmin && image.uploadedById !== viewer.userId) {
    throw new AppError("Only the uploader or an admin can delete this image", 403);
  }

  await tenantDb.$transaction([
    tenantDb.treatmentItemImage.update({
      where: { id: imageId },
      data: { deletedAt: new Date(), deletedById: viewer.userId },
    }),
    auditService.record(tenantDb, {
      organizationId,
      actorId: viewer.userId,
      action: "treatment_image.delete",
      entityType: "treatment_item_image",
      entityId: imageId,
      patientId: image.patientId,
      metadata: { treatmentPlanItemId: itemId, kind: image.kind, uploadedById: image.uploadedById },
    }),
  ]);

  try {
    await deleteObject(image.storageKey);
    await adjustStorageUsage(organizationId, -image.sizeBytes);
  } catch (err) {
    logger.warn(`Failed to delete stored treatment image ${image.storageKey}: ${(err as Error).message}`);
  }
}

export const treatmentImageService = {
  uploadImages,
  listItemImages,
  listPlanImages,
  updateImage,
  deleteImage,
};
