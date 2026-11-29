import { Queue } from "bullmq";
import { redis } from "@/lib/redis";

export const SUBSCRIPTION_LIFECYCLE_QUEUE = "subscription-lifecycle";

export const subscriptionLifecycleQueue = new Queue(SUBSCRIPTION_LIFECYCLE_QUEUE, { connection: redis });

// Daily sweep for trial/overdue reminders and setting purge_after once an
// org locks (see subscription.lifecycle.ts). Stable jobId makes re-adding
// it on every restart idempotent.
export async function scheduleSubscriptionLifecycleJob(): Promise<void> {
  await subscriptionLifecycleQueue.add(
    "sweep",
    {},
    {
      jobId: "subscription-lifecycle-daily",
      repeat: { pattern: "0 2 * * *" }, // 02:00 UTC daily
    },
  );
}
