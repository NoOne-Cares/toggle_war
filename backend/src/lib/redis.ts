import Redis, { RedisOptions } from "ioredis";
import { env } from "@/config/env";

export const redisConnectionOptions: RedisOptions = {
  maxRetriesPerRequest: null,
};

export const redis = new Redis(env.redisUrl, redisConnectionOptions);
