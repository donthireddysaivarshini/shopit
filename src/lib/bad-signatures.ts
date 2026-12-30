import { getRedisProducer } from "@/lib/redis";

/** Messages with a wrong signature are not kept, only counted, so that the watchman can tell (§13). */
const key = (at: number) => `shopit:bad-signatures:${Math.floor(at / 3_600_000)}`;

export async function countBadSignature(now = Date.now()): Promise<void> {
  const redis = getRedisProducer();
  await redis?.multi().incr(key(now)).expire(key(now), 7200).exec().catch(() => undefined);
}
/** Of this hour and the one before. */
export async function recentBadSignatures(now = Date.now()): Promise<number> {
  const values = (await getRedisProducer()?.mget(key(now), key(now - 3_600_000))) ?? [];
  return values.reduce((sum, v) => sum + Number(v ?? 0), 0);
}
