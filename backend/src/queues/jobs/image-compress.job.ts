import { Queue } from "bullmq";
import { redis } from "@/lib/redis";

export const IMAGE_COMPRESS_QUEUE = "image-compress";

export interface ImageCompressJobData {
  // R2 object key to download, compress, and overwrite in place. The
  // public URL doesn't change — only the bytes behind it do.
  key: string;
}

export const imageCompressQueue = new Queue<ImageCompressJobData>(IMAGE_COMPRESS_QUEUE, {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: true,
    removeOnFail: 100,
  },
});
