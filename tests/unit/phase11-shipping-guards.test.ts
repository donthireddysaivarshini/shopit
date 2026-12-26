import { describe, expect, it } from "vitest";
import {
  canTransitionShipmentStatus,
  isValidIndianPincode,
  validateTrackingUrl,
} from "@/lib/shipping/guards";

describe("Phase 11: Shipping pincode, lifecycle & tracking URL guards", () => {
  it("validates 6-digit Indian pincodes starting with 1-9", () => {
    expect(isValidIndianPincode("500037")).toBe(true);
    expect(isValidIndianPincode("110001")).toBe(true);
    expect(isValidIndianPincode("000000")).toBe(false);
    expect(isValidIndianPincode("50003")).toBe(false);
    expect(isValidIndianPincode("50003A")).toBe(false);
  });

  it("enforces monotonic shipment status transitions (AC-SHIP-01)", () => {
    expect(canTransitionShipmentStatus("PENDING", "LABEL_CREATED")).toBe(true);
    expect(canTransitionShipmentStatus("PENDING", "DELIVERED")).toBe(false);
    expect(canTransitionShipmentStatus("LABEL_CREATED", "PICKED_UP")).toBe(true);
    expect(canTransitionShipmentStatus("IN_TRANSIT", "DELIVERED")).toBe(true);
    expect(canTransitionShipmentStatus("DELIVERED", "CANCELLED")).toBe(false);
    expect(canTransitionShipmentStatus("OUT_FOR_DELIVERY", "RTO_INITIATED")).toBe(true);
    expect(canTransitionShipmentStatus("RTO_INITIATED", "RTO_DELIVERED")).toBe(true);
  });

  it("allows only https tracking URLs", () => {
    expect(validateTrackingUrl("https://track.example.com/awb/123")).toBe(
      "https://track.example.com/awb/123"
    );
    expect(validateTrackingUrl("http://insecure.example.com")).toBeNull();
    expect(validateTrackingUrl("javascript:alert(1)")).toBeNull();
  });
});
