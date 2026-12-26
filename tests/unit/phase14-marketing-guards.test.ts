import { describe, expect, it } from "vitest";
import {
  buildPurchaseEventDedupeKey,
  isValidGa4MeasurementId,
  isValidMetaPixelId,
} from "@/lib/integrations/marketing-guards";

describe("Phase 14: Marketing tracking ID & purchase dedupe guards (AC-INT-01)", () => {
  it("validates GA4 Measurement IDs and rejects script injection", () => {
    expect(isValidGa4MeasurementId("G-AB12CD34EF")).toBe(true);
    expect(isValidGa4MeasurementId("UA-12345-1")).toBe(false);
    expect(isValidGa4MeasurementId("G-123');alert(1)//")).toBe(false);
  });

  it("validates Meta Pixel IDs strictly as 10-20 digits", () => {
    expect(isValidMetaPixelId("123456789012345")).toBe(true);
    expect(isValidMetaPixelId("12345")).toBe(false);
    expect(isValidMetaPixelId("12345<script>")).toBe(false);
  });

  it("builds stable per-store/per-order purchase dedupe keys", () => {
    expect(buildPurchaseEventDedupeKey({ storeId: "s1", orderId: "ord_9" })).toBe("purchase:s1:ord_9");
    expect(buildPurchaseEventDedupeKey({ storeId: "s2", orderId: "ord_9" })).toBe("purchase:s2:ord_9");
  });
});
