import { app } from "@/app";
import { env } from "@/config/env";
import { logger } from "@/lib/logger";
import { controlDb } from "@/lib/control-prisma";
import { redis } from "@/lib/redis";
import { tenantFlags } from "@/lib/tenant-flags";
import { experiments } from "@/lib/tenant-flags/experiments";

const server = app.listen(env.port, () => {
  logger.info(`Server listening on port ${env.port}`);
});

async function shutdown() {
  logger.info("Shutting down...");
  server.close();
  await experiments.close();
  await tenantFlags.close();
  await controlDb.$disconnect();
  redis.disconnect();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
