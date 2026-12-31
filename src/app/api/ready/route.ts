import { prisma } from "@/lib/db";
import { getRedisProducer } from "@/lib/redis";

export const dynamic = "force-dynamic";

/**
 * May this copy of the website get visitors? Only what a page needs: database and Redis. The worker is
 * not asked here, because shops stay open without it; /api/health tells about the worker too.
 */
export async function GET() {
  try {
    await Promise.all([prisma.$queryRaw`SELECT 1`, getRedisProducer()?.ping()]);
    return new Response("ready", { headers: { "Cache-Control": "no-store" } });
  } catch {
    return new Response("not ready", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
