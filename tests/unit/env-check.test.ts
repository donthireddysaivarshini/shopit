import { describe, expect, it } from "vitest";
import { findEnvProblems } from "@/lib/env-check";

const secret = "x".repeat(40);
const good = {
  NODE_ENV: "production", DATABASE_URL: "postgresql://h/db", REDIS_URL: "redis://r", NEXTAUTH_SECRET: secret,
  SHOPPER_AUTH_SECRET: secret, ADMIN_AUTH_SECRET: secret, INTEGRATION_ENCRYPTION_KEY: "k",
  NEXT_PUBLIC_ROOT_DOMAIN: "shopit.in", STORE_ROOT_DOMAIN: "shopitstores.in",
};

describe("Start-up environment check (AC-OPS-07)", () => {
  it("accepts a complete production environment and never blocks development", () => {
    expect(findEnvProblems(good)).toEqual([]);
    expect(findEnvProblems({ NODE_ENV: "development" })).toEqual([]);
  });

  it("names what is missing, without printing values", () => {
    const problems = findEnvProblems({ ...good, REDIS_URL: " ", NEXTAUTH_SECRET: "short-secret-value" });
    expect(problems).toContain("REDIS_URL is missing");
    expect(problems.join()).toContain("NEXTAUTH_SECRET");
    expect(problems.join()).not.toContain("short-secret-value");
  });

  it("refuses example secrets and the development token switch", () => {
    expect(findEnvProblems({ ...good, ADMIN_AUTH_SECRET: "replace-with-32-byte-random-secret" })).toHaveLength(1);
    expect(findEnvProblems({ ...good, DEV_EXPOSE_TOKENS: "true" })).toHaveLength(1);
  });

  it("refuses a loopback HOSTNAME, which breaks every store page", () => {
    expect(findEnvProblems({ ...good, HOSTNAME: "127.0.0.1" })).toHaveLength(1);
    expect(findEnvProblems({ ...good, HOSTNAME: "0.0.0.0" })).toEqual([]);
  });
});
