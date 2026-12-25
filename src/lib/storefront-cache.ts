import { getRedisProducer } from "@/lib/redis";

const DEFAULT_TTL_SECONDS = 60;

export async function getOrSetStorefrontCache<T>(
  key: string,
  loader: () => Promise<T>,
  ttlSeconds = DEFAULT_TTL_SECONDS
): Promise<T> {
  const redis = getRedisProducer();
  if (redis) {
    try {
      const cached = await redis.get(key);
      if (cached) return JSON.parse(cached) as T;
    } catch {
      // Fallback to loader
    }
  }

  const value = await loader();
  if (redis) {
    try {
      await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch {
      // Ignore cache write errors
    }
  }
  return value;
}

export async function invalidateStorefrontCache(keys: string[]): Promise<void> {
  const redis = getRedisProducer();
  if (!redis || keys.length === 0) return;
  try {
    await redis.del(...keys);
  } catch {
    // Non-fatal
  }
}
