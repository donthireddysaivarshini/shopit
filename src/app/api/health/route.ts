import { WORKER_HEARTBEAT_KEY } from "@/lib/queues";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getRedisProducer } from "@/lib/redis";

export const dynamic = "force-dynamic";


export async function GET() {
  const checks: {
    postgres: "ok" | "error";
    redis: "ok" | "unconfigured" | "error";
    worker: "ok" | "stale" | "unconfigured" | "error";
  } = {
    postgres: "error",
    redis: "unconfigured",
    worker: "unconfigured",
  };

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.postgres = "ok";
  } catch {
    checks.postgres = "error";
  }

  try {
    const redis = getRedisProducer();
    if (redis) {
      const pong = await redis.ping();
      checks.redis = pong === "PONG" ? "ok" : "error";
      const lastBeat = await redis.get(WORKER_HEARTBEAT_KEY);
      if (lastBeat) {
        const ageMs = Date.now() - Number(lastBeat);
        checks.worker = Number.isFinite(ageMs) && ageMs < 60_000 ? "ok" : "stale";
      } else {
        checks.worker = "stale";
      }
    }
  } catch {
    checks.redis = "error";
    checks.worker = "error";
  }

  const isProd = process.env.NODE_ENV === "production";
  const healthy =
    checks.postgres === "ok" &&
    (isProd
      ? checks.redis === "ok" && checks.worker === "ok"
      : checks.redis === "ok" || checks.redis === "unconfigured");

  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      checks,
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 }
  );
}
