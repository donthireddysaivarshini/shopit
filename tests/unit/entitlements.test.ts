import { describe, expect, it } from "vitest";
import { computeSaasGstBreakdown, isSubscriptionEntitledNow } from "@/lib/entitlements";
import { computeRazorpaySignature, verifyRazorpaySignature } from "@/lib/billing/provider";

describe("SaaS Entitlements, GST Breakdown & Razorpay HMAC (UT-05)", () => {
  it("evaluates trial, active, grace-period, expired, and cancelled subscription windows", () => {
    const future = new Date(Date.now() + 86_400_000);
    const past = new Date(Date.now() - 86_400_000);

    expect(isSubscriptionEntitledNow({ status: "ACTIVE", trialEndsAt: null, graceEndsAt: null, currentPeriodEnd: past })).toBe(true);
    expect(isSubscriptionEntitledNow({ status: "TRIALING", trialEndsAt: future, graceEndsAt: null, currentPeriodEnd: null })).toBe(true);
    expect(isSubscriptionEntitledNow({ status: "TRIALING", trialEndsAt: past, graceEndsAt: null, currentPeriodEnd: null })).toBe(false);
    expect(isSubscriptionEntitledNow({ status: "PAST_DUE", trialEndsAt: null, graceEndsAt: future, currentPeriodEnd: null })).toBe(true);
    expect(isSubscriptionEntitledNow({ status: "PAST_DUE", trialEndsAt: null, graceEndsAt: past, currentPeriodEnd: null })).toBe(false);
    expect(isSubscriptionEntitledNow({ status: "EXPIRED", trialEndsAt: null, graceEndsAt: null, currentPeriodEnd: future })).toBe(false);
    expect(isSubscriptionEntitledNow({ status: "CANCELLED", trialEndsAt: null, graceEndsAt: null, currentPeriodEnd: future })).toBe(true);
    expect(isSubscriptionEntitledNow({ status: "CANCELLED", trialEndsAt: null, graceEndsAt: null, currentPeriodEnd: past })).toBe(false);
  });

  it("splits 18% GST into CGST+SGST for intra-state (Karnataka 29) and IGST otherwise", () => {
    const intra = computeSaasGstBreakdown(100000, "29");
    expect(intra.gstInPaise).toBe(18000);
    expect(intra.cgstInPaise).toBe(9000);
    expect(intra.sgstInPaise).toBe(9000);
    expect(intra.igstInPaise).toBe(0);
    expect(intra.totalInPaise).toBe(118000);

    const inter = computeSaasGstBreakdown(100000, "27");
    expect(inter.gstInPaise).toBe(18000);
    expect(inter.cgstInPaise).toBe(0);
    expect(inter.sgstInPaise).toBe(0);
    expect(inter.igstInPaise).toBe(18000);
  });

  it("verifies Razorpay webhook HMAC-SHA256 on raw body", () => {
    const secret = "test_secret_123";
    const rawBody = JSON.stringify({ event: "subscription.activated", amount: 99900 });
    const sig = computeRazorpaySignature(rawBody, secret);

    expect(verifyRazorpaySignature(rawBody, sig, secret)).toBe(true);
    expect(verifyRazorpaySignature(rawBody + " ", sig, secret)).toBe(false);
    expect(verifyRazorpaySignature(rawBody, "tampered", secret)).toBe(false);
  });
});
