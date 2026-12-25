import { describe, expect, it, vi } from "vitest";

const findManyMock = vi.hoisted(() => vi.fn(async () => [] as Array<Record<string, unknown>>));

vi.mock("@/lib/db", () => ({
  prisma: {
    merchantIntegration: {
      findMany: findManyMock,
    },
  },
}));

import { getStoreCheckoutPaymentOptions } from "@/lib/payments/integrations";

describe("Phase 0 Tasks 0.8 & 0.9: Checkout payment guards (B-03, B-04, B-05)", () => {
  it("returns empty array when no payment integration is enabled (no PhonePe fallback)", async () => {
    findManyMock.mockResolvedValueOnce([]);
    const options = await getStoreCheckoutPaymentOptions("store_1", 100000);
    expect(options).toEqual([]);
  });

  it("hides RAZORPAY and CASHFREE unless PHASE_9_PAYMENTS_ENABLED is true", async () => {
    findManyMock.mockResolvedValueOnce([
      { provider: "RAZORPAY", isEnabled: true, settings: {} },
      { provider: "CASHFREE", isEnabled: true, settings: {} },
      { provider: "COD", isEnabled: true, settings: { feeInPaise: 0 } },
    ]);
    const options = await getStoreCheckoutPaymentOptions("store_1", 100000);
    expect(options.map((o) => o.provider)).toEqual(["COD"]);
  });
});
