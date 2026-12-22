import { describe, expect, it } from "vitest";
import { GET as healthGet } from "@/app/api/health/route";
import { getQueue, SHOPIT_QUEUES } from "@/lib/queues";

describe("health endpoint & queue configuration (Phase 2)", () => {
  it("returns structured JSON from GET /api/health", async () => {
    const res = await healthGet();
    const json = (await res.json()) as {
      status: string;
      checks: { postgres: string; redis: string; worker: string };
      timestamp: string;
    };

    expect([200, 503]).toContain(res.status);
    expect(json.checks).toHaveProperty("postgres");
    expect(json.checks).toHaveProperty("redis");
    expect(json.checks).toHaveProperty("worker");
    expect(typeof json.timestamp).toBe("string");
  });

  it("returns null queue gracefully in non-prod when REDIS_URL is unset", () => {
    const prev = process.env.REDIS_URL;
    process.env.REDIS_URL = "";
    const queue = getQueue(SHOPIT_QUEUES.SYSTEM_PING);
    expect(queue).toBeNull();
    if (prev !== undefined) process.env.REDIS_URL = prev;
  });
});
