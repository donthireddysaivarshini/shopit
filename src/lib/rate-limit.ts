import { getRedisProducer } from "@/lib/redis";

export type RateLimitInput = {
  key: string;
  limit: number;
  windowSeconds: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
};

const MEMORY_BUCKETS = new Map<string, { count: number; expiresAtMs: number }>();

const REDIS_PATIENCE_MS = 1_000;
const MAX_BUCKETS = 10_000;
let lastWarning = 0;

const SLIDING_INCR_SCRIPT = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
end
local ttl = redis.call("TTL", KEYS[1])
return { current, ttl }
`;

function checkMemoryRateLimit({ key, limit, windowSeconds }: RateLimitInput): RateLimitResult {
  const now = Date.now();
  const existing = MEMORY_BUCKETS.get(key);

  if (!existing || existing.expiresAtMs <= now) {
    if (MEMORY_BUCKETS.size >= MAX_BUCKETS) for (const [old, bucket] of MEMORY_BUCKETS) if (bucket.expiresAtMs <= now) MEMORY_BUCKETS.delete(old);
    const expiresAtMs = now + windowSeconds * 1000;
    MEMORY_BUCKETS.set(key, { count: 1, expiresAtMs });
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      resetAt: new Date(expiresAtMs),
    };
  }

  existing.count += 1;
  return {
    allowed: existing.count <= limit,
    remaining: Math.max(0, limit - existing.count),
    resetAt: new Date(existing.expiresAtMs),
  };
}

export async function checkRateLimit(input: RateLimitInput): Promise<RateLimitResult> {
  const redis = getRedisProducer();
  if (!redis) {
    return checkMemoryRateLimit(input);
  }

  try {
    const namespacedKey = `shopit:rl:${input.key}`;
    const raw = await Promise.race([
      redis.eval(SLIDING_INCR_SCRIPT, 1, namespacedKey, String(input.windowSeconds)) as Promise<[number, number]>,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("no answer in time")), REDIS_PATIENCE_MS).unref?.()),
    ]);
    const count = Number(raw[0]);
    const ttlSeconds = Math.max(1, Number(raw[1]) || input.windowSeconds);
    return {
      allowed: count <= input.limit,
      remaining: Math.max(0, input.limit - count),
      resetAt: new Date(Date.now() + ttlSeconds * 1000),
    };
  } catch (err) {
    // Without Redis each server counts for itself: still a limit, and shops go on selling (§11).
    if (Date.now() - lastWarning > 60_000) {
      lastWarning = Date.now();
      console.error("[rate-limit] Redis is not available, counting in this process:", err instanceof Error ? err.message : "unknown error");
    }
    return checkMemoryRateLimit(input);
  }
}

export function resetMemoryRateLimitsForTests(): void {
  MEMORY_BUCKETS.clear();
}
