import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";

// Best-effort read-through cache for read-mostly data. Redis failures are
// logged and fall through to the loader, so the cache can never fail a
// request. Only cache data whose every write path calls del() below —
// a value that could go stale without invalidation doesn't belong here.
//
// Values round-trip through JSON (Dates/Decimals come back as strings), so
// only cache results that go straight to res.json, not ones used in math.

export const cacheKeys = {
  orgBySlug: (slug: string) => `cache:org:slug:${slug}`,
  orgSchedule: (organizationId: string) => `cache:org:schedule:${organizationId}`,
  findingCatalog: (organizationId: string) => `cache:catalog:finding:${organizationId}`,
  diagnosisCatalog: (organizationId: string) => `cache:catalog:diagnosis:${organizationId}`,
  labItems: (organizationId: string) => `cache:catalog:lab-items:${organizationId}`,
  labs: (organizationId: string) => `cache:catalog:labs:${organizationId}`,
};

async function getOrSet<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
  try {
    const cached = await redis.get(key);
    if (cached !== null) return JSON.parse(cached) as T;
  } catch (err) {
    logger.warn(`Cache read failed for ${key}: ${(err as Error).message}`);
  }

  const value = await loader();
  // Misses (null/undefined) aren't cached: a "not found" that's about to
  // become found (e.g. a slug being registered) must not stick around.
  if (value === null || value === undefined) return value;
  redis
    .set(key, JSON.stringify(value), "EX", ttlSeconds)
    .catch((err) => logger.warn(`Cache write failed for ${key}: ${err.message}`));
  return value;
}

async function del(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await redis.del(...keys).catch((err) => logger.warn(`Cache invalidate failed: ${err.message}`));
}

// For scripts that change data shared across orgs (global catalog rows,
// plan prices) — SCAN rather than KEYS so it never blocks Redis.
async function delByPrefix(prefix: string): Promise<void> {
  try {
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", `${prefix}*`, "COUNT", 500);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");
  } catch (err) {
    logger.warn(`Cache prefix invalidate failed for ${prefix}: ${(err as Error).message}`);
  }
}

export const cache = { getOrSet, del, delByPrefix };
