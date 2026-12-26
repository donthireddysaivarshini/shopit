import { describe, expect, it } from "vitest";
import { buildCheckoutIdempotencyKey, computeCheckoutTotals } from "@/lib/checkout/totals";

describe("Phase 8: Authoritative checkout totals & idempotency", () => {
  it("computes intra-state CGST/SGST split and shipping below free threshold (AC-CHK-01)", () => {
    const res = computeCheckoutTotals({
      lines: [{ unitPriceInPaise: 59000, quantity: 1, gstRatePercent: 18 }],
      discountInPaise: 0,
      flatShippingInPaise: 7900,
      freeShippingThresholdInPaise: 99900,
      isInterState: false,
    });

    expect(res.subtotalInPaise).toBe(59000);
    expect(res.totalTaxInPaise).toBe(9000);
    expect(res.cgstInPaise).toBe(4500);
    expect(res.sgstInPaise).toBe(4500);
    expect(res.igstInPaise).toBe(0);
    expect(res.shippingInPaise).toBe(7900);
    expect(res.freeShippingUnlocked).toBe(false);
    expect(res.amountToFreeShippingInPaise).toBe(40900);
    expect(res.grandTotalInPaise).toBe(66900);
  });

  it("computes inter-state IGST, caps discount safely, and unlocks free shipping", () => {
    const res = computeCheckoutTotals({
      lines: [{ unitPriceInPaise: 118000, quantity: 1, gstRatePercent: 18 }],
      discountInPaise: 200000, // exceeds subtotal -> capped
      flatShippingInPaise: 7900,
      freeShippingThresholdInPaise: 99900,
      isInterState: true,
    });

    expect(res.discountInPaise).toBe(118000);
    expect(res.grandTotalInPaise).toBe(0);
    expect(res.shippingInPaise).toBe(0);
  });

  it("produces deterministic idempotency keys per store/cart/nonce (AC-CHK-02)", () => {
    const k1 = buildCheckoutIdempotencyKey({ storeId: "s1", cartFingerprint: "p1:2", clientNonce: "n1" });
    const k2 = buildCheckoutIdempotencyKey({ storeId: "s1", cartFingerprint: "p1:2", clientNonce: "n1" });
    const k3 = buildCheckoutIdempotencyKey({ storeId: "s2", cartFingerprint: "p1:2", clientNonce: "n1" });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });
});
