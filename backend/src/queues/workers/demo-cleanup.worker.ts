import { Worker } from "bullmq";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { DEMO_CLEANUP_QUEUE } from "@/queues/jobs/demo-cleanup.job";
import { demoService } from "@/modules/demo/demo.service";

export const demoCleanupWorker = new Worker(
  DEMO_CLEANUP_QUEUE,
  async () => {
    await demoService.purgeExpired();
  },
  { connection: redis },
);

demoCleanupWorker.on("failed", (job, err) => {
  logger.error(`Demo cleanup job ${job?.id} failed: ${err.message}`);
});
