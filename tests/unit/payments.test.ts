import { createHash, createHmac, randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { verifyRazorpayRawBodySignature } from "@/lib/payments/razorpay";
import { verifyCashfreeWebhookSignature } from "@/lib/payments/cashfree";
import { verifyPhonePeV2WebhookAuth } from "@/lib/payments/phonepe-v2";
import { computeCheckoutTotals, evaluateCodEligibility } from "@/lib/payments/cod";
import { encryptIntegrationCredentials, decryptIntegrationCredentials } from "@/lib/payments/integrations";

describe("Phase 11 Payment Adapters, COD Rules & Crypto (Unit)", () => {
  it("verifies Razorpay, Cashfree, and PhonePe v2 webhook signatures with constant-time checks", () => {
    const rawBody = JSON.stringify({ event: "payment.captured", id: "evt_1" });

    // Razorpay
    const rzpSecret = "rzp_wh_secret";
    const rzpSig = createHmac("sha256", rzpSecret).update(rawBody).digest("hex");
    expect(verifyRazorpayRawBodySignature(rawBody, rzpSig, rzpSecret)).toBe(true);
    expect(verifyRazorpayRawBodySignature(rawBody, `${rzpSig.slice(0, -1)}x`, rzpSecret)).toBe(false);

    // Cashfree
    const cfSecret = "cf_wh_secret";
    const ts = "1700000000";
    const cfSig = createHmac("sha256", cfSecret).update(`${ts}${rawBody}`).digest("base64");
    expect(verifyCashfreeWebhookSignature(ts, rawBody, cfSig, cfSecret)).toBe(true);
    expect(verifyCashfreeWebhookSignature(ts, rawBody, "invalid==", cfSecret)).toBe(false);

    // PhonePe v2
    const ppHash = createHash("sha256").update("user:pass").digest("hex");
    expect(verifyPhonePeV2WebhookAuth(`SHA256 ${ppHash}`, "user", "pass")).toBe(true);
    expect(verifyPhonePeV2WebhookAuth(ppHash, "user", "pass")).toBe(true);
    expect(verifyPhonePeV2WebhookAuth("wrong", "user", "pass")).toBe(false);
  });

  it("enforces COD min/max order rules and computes authoritative checkout totals", () => {
    const settings = { feeInPaise: 4000, minOrderInPaise: 20000, maxOrderInPaise: 150000 };
    expect(evaluateCodEligibility(10000, settings).eligible).toBe(false);
    expect(evaluateCodEligibility(200000, settings).eligible).toBe(false);
    expect(evaluateCodEligibility(50000, settings)).toEqual({ eligible: true, feeInPaise: 4000, requireOtp: false });

    const totals = computeCheckoutTotals({
      subtotalInPaise: 50000,
      discountInPaise: 5000,
      freeShippingThresholdInPaise: 99900,
      flatShippingInPaise: 6000,
      paymentMethod: "COD",
      codFeeInPaise: 4000,
    });
    expect(totals).toEqual({
      discountedSubtotal: 45000,
      shippingInPaise: 6000,
      codFeeInPaise: 4000,
      totalInPaise: 55000,
    });
  });

  it("binds encrypted BYO gateway credentials to storeId:provider AAD", () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", randomBytes(32).toString("hex"));
    const enc = encryptIntegrationCredentials("store_1", "RAZORPAY", { keyId: "rzp_1", keySecret: "sec_1" });
    expect(decryptIntegrationCredentials( "store_1", "RAZORPAY", enc)).toEqual({ keyId: "rzp_1", keySecret: "sec_1" });
    expect(() => decryptIntegrationCredentials("store_2", "RAZORPAY", enc)).toThrow();
    expect(() => decryptIntegrationCredentials("store_1", "CASHFREE", enc)).toThrow();
  });
});
