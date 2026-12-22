import IORedis, { type RedisOptions } from "ioredis";

export function getRedisUrl(): string | null {
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("REDIS_URL must be configured in production.");
    }
    return null;
  }
  return url;
}

const producerBaseOptions: RedisOptions = {
  maxRetriesPerRequest: 3,
  lazyConnect: true,
  enableReadyCheck: true,
};

const globalForRedis = globalThis as unknown as {
  redisProducer: IORedis | undefined;
};

/**
 * Fast-fail Redis client for web requests (rate limiting, caching, BullMQ producers).
 * Returns null in local dev/test when REDIS_URL is not configured.
 */
export function getRedisProducer(): IORedis | null {
  const url = getRedisUrl();
  if (!url) return null;

  if (!globalForRedis.redisProducer) {
    globalForRedis.redisProducer = new IORedis(url, producerBaseOptions);
  }
  return globalForRedis.redisProducer;
}

/**
 * Dedicated blocking connection for BullMQ Workers & QueueEvents.
 * BullMQ strictly requires `maxRetriesPerRequest: null`.
 */
export function createRedisWorkerConnection(): IORedis {
  const url = process.env.REDIS_URL?.trim() || "redis://127.0.0.1:6379";
  return new IORedis(url, {
    maxRetriesPerRequest: null,
    retryStrategy: (times: number) => Math.min(Math.max(times * 250, 500), 10_000),
  });
}
