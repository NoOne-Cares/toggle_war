import { Worker } from "bullmq";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { SUBSCRIPTION_LIFECYCLE_QUEUE } from "@/queues/jobs/subscription-lifecycle.job";
import { runSubscriptionLifecycle } from "@/modules/subscription/subscription.lifecycle";

export const subscriptionLifecycleWorker = new Worker(
  SUBSCRIPTION_LIFECYCLE_QUEUE,
  async () => {
    await runSubscriptionLifecycle();
  },
  { connection: redis },
);

subscriptionLifecycleWorker.on("failed", (job, err) => {
  logger.error(`Subscription lifecycle job ${job?.id} failed: ${err.message}`);
});
