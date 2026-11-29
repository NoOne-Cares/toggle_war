import { Queue } from "bullmq";
import { redis } from "@/lib/redis";

export const DEMO_CLEANUP_QUEUE = "demo-cleanup";

export const demoCleanupQueue = new Queue(DEMO_CLEANUP_QUEUE, { connection: redis });

// Hourly removal of day-old demo clinics. The stable jobId makes re-adding it on
// every restart idempotent.
export async function scheduleDemoCleanupJob(): Promise<void> {
  await demoCleanupQueue.add("sweep", {}, { jobId: "demo-cleanup-hourly", repeat: { pattern: "15 * * * *" } });
}
