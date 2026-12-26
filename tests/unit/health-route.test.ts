import { describe, expect, it, vi } from "vitest";

const queryRawMock = vi.hoisted(() => vi.fn(async () => [{ "?column?": 1 }]));
const pingMock = vi.hoisted(() => vi.fn(async () => "PONG"));
const getMock = vi.hoisted(() => vi.fn(async () => null as string | null));

vi.mock("@/lib/db", () => ({
  prisma: { $queryRaw: queryRawMock },
}));
vi.mock("@/lib/redis", () => ({
  getRedisProducer: vi.fn(() => ({ ping: pingMock, get: getMock })),
}));

import { GET } from "@/app/api/health/route";

describe("Phase 0 Task 0.12: Health endpoint worker check", () => {
  it("returns 503 in production when worker heartbeat is missing/stale", async () => {
    vi.stubEnv("NODE_ENV", "production");
    getMock.mockResolvedValueOnce(null);
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.checks.worker).toBe("stale");
  });

  it("returns 200 in production when postgres, redis, and worker heartbeat are ok", async () => {
    vi.stubEnv("NODE_ENV", "production");
    getMock.mockResolvedValueOnce(String(Date.now()));
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
  });
});
