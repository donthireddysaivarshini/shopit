import { describe, expect, it } from "vitest";
import {
  canActivateCustomDomain,
  evaluateBackupFreshness,
} from "@/lib/domains/ssl-readiness";

describe("Phase 15: Custom domain TLS readiness & backup ops guards", () => {
  it("requires TXT verification, DNS routing, and active store before activating TLS (AC-DOM-01)", () => {
    expect(canActivateCustomDomain({ txtVerified: false, routingVerified: true, storeStatus: "ACTIVE" }).allowed).toBe(false);
    expect(canActivateCustomDomain({ txtVerified: true, routingVerified: false, storeStatus: "ACTIVE" }).allowed).toBe(false);
    expect(canActivateCustomDomain({ txtVerified: true, routingVerified: true, storeStatus: "SUSPENDED" }).allowed).toBe(false);
    expect(canActivateCustomDomain({ txtVerified: true, routingVerified: true, storeStatus: "ACTIVE" }).allowed).toBe(true);
  });

  it("evaluates backup freshness within the configured SLA window (AC-OPS-01)", () => {
    const now = new Date("2026-12-26T12:00:00Z");
    expect(evaluateBackupFreshness({ lastBackupAt: null, now })).toEqual({ healthy: false, ageHours: null });
    expect(
      evaluateBackupFreshness({
        lastBackupAt: new Date("2026-12-26T06:00:00Z"),
        maxAgeHours: 24,
        now,
      })
    ).toEqual({ healthy: true, ageHours: 6 });
    expect(
      evaluateBackupFreshness({
        lastBackupAt: new Date("2026-12-24T00:00:00Z"),
        maxAgeHours: 24,
        now,
      }).healthy
    ).toBe(false);
  });
});
