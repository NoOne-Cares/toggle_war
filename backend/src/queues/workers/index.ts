import { emailWorker } from "@/queues/workers/email.worker";
import { imageCompressWorker } from "@/queues/workers/image-compress.worker";
import { subscriptionLifecycleWorker } from "@/queues/workers/subscription-lifecycle.worker";
import { scheduleSubscriptionLifecycleJob } from "@/queues/jobs/subscription-lifecycle.job";
import { demoCleanupWorker } from "@/queues/workers/demo-cleanup.worker";
import { scheduleDemoCleanupJob } from "@/queues/jobs/demo-cleanup.job";
import { controlDb } from "@/lib/control-prisma";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";

const workers = [emailWorker, imageCompressWorker, subscriptionLifecycleWorker, demoCleanupWorker];

scheduleDemoCleanupJob().catch((err) => logger.error(`Failed to schedule demo cleanup job: ${err.message}`));

scheduleSubscriptionLifecycleJob().catch((err) =>
  logger.error(`Failed to schedule subscription lifecycle job: ${err.message}`),
);

logger.info("Workers started");

// `docker stop` (and any restart) sends SIGTERM. Let in-flight jobs finish
// instead of being cut off mid-way and left for BullMQ's stalled-job check.
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, closing workers...`);
  try {
    await Promise.all(workers.map((worker) => worker.close()));
    await controlDb.$disconnect();
    redis.disconnect();
  } catch (err) {
    logger.error(`Error while closing workers: ${(err as Error).message}`);
  } finally {
    process.exit(0);
  }
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
