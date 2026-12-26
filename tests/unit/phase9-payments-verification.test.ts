import { describe, expect, it } from "vitest";
import { canTransitionRefundStatus, verifyPaymentMatch } from "@/lib/payments/verify";

describe("Phase 9: Payment verification & refund lifecycle guards", () => {
  it("accepts exact server-verified provider/amount/currency/status matches (AC-PAY-01)", () => {
    expect(
      verifyPaymentMatch({
        expected: { provider: "RAZORPAY", amountInPaise: 149900, currency: "INR" },
        received: { provider: "RAZORPAY", amountInPaise: 149900, currency: "INR", status: "CAPTURED" },
        nodeEnv: "production",
      })
    ).toEqual({ ok: true });
  });

  it("rejects amount, currency, provider mismatches and MOCK in production (Rule 8)", () => {
    expect(
      verifyPaymentMatch({
        expected: { provider: "MOCK", amountInPaise: 50000, currency: "INR" },
        received: { provider: "MOCK", amountInPaise: 50000, currency: "INR", status: "PAID" },
        nodeEnv: "production",
      }).ok
    ).toBe(false);

    expect(
      verifyPaymentMatch({
        expected: { provider: "RAZORPAY", amountInPaise: 50000, currency: "INR" },
        received: { provider: "RAZORPAY", amountInPaise: 49900, currency: "INR", status: "CAPTURED" },
      }).ok
    ).toBe(false);

    expect(
      verifyPaymentMatch({
        expected: { provider: "RAZORPAY", amountInPaise: 50000, currency: "INR" },
        received: { provider: "PHONEPE", amountInPaise: 50000, currency: "INR", status: "CAPTURED" },
      }).ok
    ).toBe(false);

    expect(
      verifyPaymentMatch({
        expected: { provider: "RAZORPAY", amountInPaise: 50000, currency: "INR" },
        received: { provider: "RAZORPAY", amountInPaise: 50000, currency: "USD", status: "CAPTURED" },
      }).ok
    ).toBe(false);
  });

  it("blocks refunds from jumping straight to SUCCEEDED without provider processing (AC-PAY-03)", () => {
    expect(canTransitionRefundStatus("REQUESTED", "SUCCEEDED")).toBe(false);
    expect(canTransitionRefundStatus("REQUESTED", "PROCESSING")).toBe(true);
    expect(canTransitionRefundStatus("PROCESSING", "SUCCEEDED")).toBe(true);
    expect(canTransitionRefundStatus("SUCCEEDED", "FAILED")).toBe(false);
  });
});
