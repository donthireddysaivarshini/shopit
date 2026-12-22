import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkRateLimit, resetMemoryRateLimitsForTests } from "@/lib/rate-limit";

describe("rate-limit helper (Phase 2)", () => {
  beforeEach(() => {
    vi.stubEnv("REDIS_URL", "");
    resetMemoryRateLimitsForTests();
  });

  it("allows up to limit requests and blocks subsequent requests in window", async () => {
    const r1 = await checkRateLimit({ key: "login:ip1", limit: 2, windowSeconds: 60 });
    const r2 = await checkRateLimit({ key: "login:ip1", limit: 2, windowSeconds: 60 });
    const r3 = await checkRateLimit({ key: "login:ip1", limit: 2, windowSeconds: 60 });

    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
  });

  it("isolates distinct rate-limit keys", async () => {
    await checkRateLimit({ key: "upload:userA", limit: 1, windowSeconds: 60 });
    const blockedA = await checkRateLimit({ key: "upload:userA", limit: 1, windowSeconds: 60 });
    const allowedB = await checkRateLimit({ key: "upload:userB", limit: 1, windowSeconds: 60 });

    expect(blockedA.allowed).toBe(false);
    expect(allowedB.allowed).toBe(true);
  });
});
