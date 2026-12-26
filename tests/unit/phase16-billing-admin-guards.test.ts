import { describe, expect, it } from "vitest";
import {
  canAdminImpersonateStore,
  canTransitionSubscriptionStatus,
  isSubscriptionEntitledAt,
} from "@/lib/billing/state-machine";

describe("Phase 16: Billing subscription state machine & admin 2FA guards", () => {
  it("enforces valid subscription lifecycle transitions (AC-BIL-01)", () => {
    expect(canTransitionSubscriptionStatus("TRIALING", "ACTIVE")).toBe(true);
    expect(canTransitionSubscriptionStatus("ACTIVE", "GRACE")).toBe(true);
    expect(canTransitionSubscriptionStatus("GRACE", "PAUSED")).toBe(true);
    expect(canTransitionSubscriptionStatus("PAUSED", "ACTIVE")).toBe(true);
    expect(canTransitionSubscriptionStatus("PENDING", "TRIALING")).toBe(false);
    expect(canTransitionSubscriptionStatus("PENDING", "GRACE")).toBe(false);
  });

  it("evaluates trial and grace period entitlement windows accurately", () => {
    const t0 = new Date("2026-12-01T00:00:00Z");
    const tEnd = new Date("2026-12-15T00:00:00Z");
    const tAfter = new Date("2026-12-16T00:00:00Z");

    expect(isSubscriptionEntitledAt({ status: "ACTIVE", now: tAfter })).toBe(true);
    expect(isSubscriptionEntitledAt({ status: "TRIALING", trialEndsAt: tEnd, now: t0 })).toBe(true);
    expect(isSubscriptionEntitledAt({ status: "TRIALING", trialEndsAt: tEnd, now: tAfter })).toBe(false);
    expect(isSubscriptionEntitledAt({ status: "GRACE", graceEndsAt: tEnd, now: t0 })).toBe(true);
    expect(isSubscriptionEntitledAt({ status: "GRACE", graceEndsAt: tEnd, now: tAfter })).toBe(false);
    expect(isSubscriptionEntitledAt({ status: "PAUSED", now: t0 })).toBe(false);
  });

  it("requires verified 2FA and audit reason for admin impersonation (AC-ADM-01)", () => {
    expect(canAdminImpersonateStore({ adminMfaVerified: false, reason: "Support ticket #12" }).allowed).toBe(false);
    expect(canAdminImpersonateStore({ adminMfaVerified: true, reason: "ok" }).allowed).toBe(false);
    expect(canAdminImpersonateStore({ adminMfaVerified: true, reason: "Support ticket #12" }).allowed).toBe(true);
  });
});
