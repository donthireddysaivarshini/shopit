import { describe, expect, it } from "vitest";
import { assertIsolatedTestDatabase, isIsolatedTestDatabaseUrl } from "../lib/db-guard";

describe("Test Database Isolation Guard (ADR-031)", () => {
  it("allows local *_test PostgreSQL URLs", () => {
    expect(isIsolatedTestDatabaseUrl("postgresql://postgres:postgres@localhost:5433/shopit_test")).toEqual({
      ok: true,
    });
    expect(isIsolatedTestDatabaseUrl("postgresql://postgres:postgres@127.0.0.1:5432/app_test")).toEqual({
      ok: true,
    });
    expect(isIsolatedTestDatabaseUrl("postgresql://postgres:postgres@postgres:5432/shopit_test")).toEqual({
      ok: true,
    });
  });

  it("rejects NeonDB, remote, or non-_test database URLs", () => {
    expect(() =>
      assertIsolatedTestDatabase("postgresql://user:pass@ep-lingering-rice.us-east-2.aws.neon.tech/neondb")
    ).toThrow(/TEST DB GUARD/);

    expect(() =>
      assertIsolatedTestDatabase("postgresql://postgres:postgres@localhost:5432/shopit_prod")
    ).toThrow(/must end with "_test"/);

    expect(() => assertIsolatedTestDatabase(undefined)).toThrow(/DATABASE_URL is missing/);
  });
});
