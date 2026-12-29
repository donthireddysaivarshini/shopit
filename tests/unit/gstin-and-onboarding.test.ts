import { describe, expect, it } from "vitest";
import { computeGstinCheckDigit, normalizeIndianPhone, validateGstin } from "@/lib/gstin";
import { computeStoreReadiness } from "@/lib/onboarding";
import { generateDefaultPolicies } from "@/lib/policy-templates";

describe("Indian GSTIN, Phone, Policy & Readiness (UT-06)", () => {
  it("validates GSTIN checksum and extracts state code and state name", () => {
    const prefix = "27AAACP1234A1Z";
    const check = computeGstinCheckDigit(prefix);
    expect(check).not.toBeNull();
    const validGstin = `${prefix}${check}`;

    const res = validateGstin(validGstin.toLowerCase());
    expect(res.valid).toBe(true);
    expect(res.normalized).toBe(validGstin);
    expect(res.stateCode).toBe("27");
    expect(res.stateName).toBe("Maharashtra");
  });

  it("rejects GSTIN with wrong check digit or unknown state code", () => {
    const prefix = "29BBBBB1111B1Z";
    const check = computeGstinCheckDigit(prefix)!;
    const wrongCheck = check === "0" ? "1" : "0";

    const badChecksum = validateGstin(`${prefix}${wrongCheck}`);
    expect(badChecksum.valid).toBe(false);
    expect(badChecksum.error).toMatch(/checksum/i);

    const badState = validateGstin("99AAACP1234A1Z0");
    expect(badState.valid).toBe(false);
  });

  it("normalizes Indian 10-digit mobile numbers into +91 E.164 format", () => {
    expect(normalizeIndianPhone("9876543210")).toBe("+919876543210");
    expect(normalizeIndianPhone("+91 98765-43210")).toBe("+919876543210");
    expect(normalizeIndianPhone("919876543210")).toBe("+919876543210");
    expect(normalizeIndianPhone("1234567890")).toBeNull();
    expect(normalizeIndianPhone("98765")).toBeNull();
  });

  it("generates all 5 storefront policy templates with merchant details", () => {
    const policies = generateDefaultPolicies({
      storeName: "Malabar Roasters",
      businessLegalName: "Malabar Coffee Pvt Ltd",
      supportEmail: "help@malabar.in",
      supportPhone: "+919876543210",
      cityState: "Kerala",
    });
    expect(policies).toHaveLength(5);
    expect(policies.map((p) => p.slug)).toEqual([
      "refund-policy",
      "shipping-policy",
      "cancellation-policy",
      "privacy-policy",
      "terms-of-service",
    ]);
    expect(policies[0].contentMd).toContain("Malabar Roasters");
    expect(policies[0].contentMd).toContain("help@malabar.in");
  });

  it("gates Go-Live strictly on owner verification and >= 1 active product", () => {
    const unverified = computeStoreReadiness({
      ownerVerified: false,
      activeProductCount: 2,
      policyCount: 4,
      hasSupportContact: true,
      hasShippingConfigured: true,
    });
    expect(unverified.canGoLive).toBe(false);

    const ready = computeStoreReadiness({
      ownerVerified: true,
      activeProductCount: 1,
      policyCount: 4,
      hasSupportContact: true,
      hasShippingConfigured: true,
    });
    expect(ready.canGoLive).toBe(true);
    expect(ready.score).toBe(100);
  });
});
