import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Phase 0 Task 0.11: HSTS scope & DEV_EXPOSE_TOKENS flag", () => {
  it("does not include includeSubDomains or preload in HSTS header (Part C D1)", () => {
    const content = readFileSync("next.config.ts", "utf8");
    expect(content).toContain("Strict-Transport-Security");
    expect(content).not.toContain("includeSubDomains");
    expect(content).not.toContain("preload");
  });

  it("gates devCode and devResetUrl behind DEV_EXPOSE_TOKENS flag (ADR-040)", () => {
    const otp = readFileSync("src/lib/otp.ts", "utf8");
    const authActions = readFileSync("src/lib/actions/auth-actions.ts", "utf8");
    expect(otp).toContain('process.env.DEV_EXPOSE_TOKENS === "true"');
    expect(authActions).toContain('process.env.DEV_EXPOSE_TOKENS === "true"');
  });
});
