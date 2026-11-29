import { Worker } from "bullmq";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/email";
import { EMAIL_QUEUE, EmailJobData } from "@/queues/jobs/email.job";

export const emailWorker = new Worker<EmailJobData>(
  EMAIL_QUEUE,
  async (job) => {
    logger.info(`Sending email to ${job.data.to}`);
    await sendEmail(job.data.to, job.data.subject, job.data.body);
  },
  { connection: redis },
);

emailWorker.on("completed", (job) => {
  logger.info(`Job ${job.id} completed`);
});

emailWorker.on("failed", (job, err) => {
  logger.error(`Job ${job?.id} failed: ${err.message}`);
});
