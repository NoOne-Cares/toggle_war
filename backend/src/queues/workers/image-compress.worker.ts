import { Worker } from "bullmq";
import sharp from "sharp";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { getObjectBuffer, uploadBuffer } from "@/lib/cloudinary";
import { adjustStorageUsage, organizationIdFromKey } from "@/lib/storage-quota";
import { IMAGE_COMPRESS_QUEUE, ImageCompressJobData } from "@/queues/jobs/image-compress.job";

const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 78;

// Runs after the raw upload has already landed in storage and the API has
// already responded — the object at `key` gets smaller moments later,
// transparently, at the same public URL (see cloudinary.ts's uploadBuffer
// for how that URL stability is achieved). Always normalizes to JPEG
// regardless of the source format — simple, predictable size.
export const imageCompressWorker = new Worker<ImageCompressJobData>(
  IMAGE_COMPRESS_QUEUE,
  async (job) => {
    const { key } = job.data;
    logger.info(`Compressing image ${key}`);

    const original = await getObjectBuffer(key);
    const originalSize = original.length;

    const compressed = await sharp(original)
      .rotate() // respect EXIF orientation before stripping it
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer();

    await uploadBuffer(key, compressed, "image/jpeg");

    // The org's usage was incremented by the raw size at upload time —
    // true it up to what the compressed object actually takes.
    const organizationId = organizationIdFromKey(key);
    if (organizationId) {
      await adjustStorageUsage(organizationId, compressed.length - originalSize);
    }

    logger.info(`Compressed ${key}: ${originalSize}B -> ${compressed.length}B`);
  },
  { connection: redis },
);

imageCompressWorker.on("completed", (job) => {
  logger.info(`Image compress job ${job.id} completed`);
});

imageCompressWorker.on("failed", (job, err) => {
  logger.error(`Image compress job ${job?.id} failed: ${err.message}`);
});
