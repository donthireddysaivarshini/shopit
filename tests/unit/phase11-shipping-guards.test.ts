import { describe, expect, it } from "vitest";
import {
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

  it("allows only https tracking URLs", () => {
    expect(validateTrackingUrl("https://track.example.com/awb/123")).toBe(
      "https://track.example.com/awb/123"
    );
    expect(validateTrackingUrl("http://insecure.example.com")).toBeNull();
    expect(validateTrackingUrl("javascript:alert(1)")).toBeNull();
  });
});
