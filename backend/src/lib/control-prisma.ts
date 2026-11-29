import { PrismaClient } from "@/generated/control-client";
import { isProduction } from "@/config/env";

declare global {
  // eslint-disable-next-line no-var
  var __controlDb__: PrismaClient | undefined;
}

export const controlDb =
  global.__controlDb__ ??
  new PrismaClient({
    log: isProduction ? ["error", "warn"] : ["query", "error", "warn"],
  });

if (!isProduction) {
  global.__controlDb__ = controlDb;
}
