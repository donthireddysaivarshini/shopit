import { describe, expect, it } from "vitest";
import { computeGstinCheckDigit, normalizeIndianPhone, validateGstin } from "@/lib/gstin";
import { computeStoreReadiness, type LaunchFacts } from "@/lib/onboarding";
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

  it("going live needs every required item, and the score counts all of them (AC-ONB-02)", () => {
    const done: LaunchFacts = {
      ownerVerified: true, planActive: true, readyProducts: 2, sampleProducts: 0, paymentMethods: 1, onlyTestPayments: false, shippingConfirmed: true, publishedPolicies: 5, policiesConfirmed: true,
      missingDetails: [], gstAnswered: true, productsWithoutGst: 0, hasLogo: true, hasOwnDomain: true, hasOrder: true,
    };
    expect(computeStoreReadiness(done)).toMatchObject({ canGoLive: true, score: 100 });
    const needed: Partial<LaunchFacts>[] = [
      { ownerVerified: false }, { planActive: false }, { readyProducts: 0 }, { sampleProducts: 3 }, { paymentMethods: 0 }, { shippingConfirmed: false }, { publishedPolicies: 4 }, { policiesConfirmed: false }, { missingDetails: ["address"] }, { gstAnswered: false },
    ];
    for (const gap of needed) expect(computeStoreReadiness({ ...done, ...gap }).canGoLive, JSON.stringify(gap)).toBe(false);
    for (const gap of [{ hasLogo: false }, { readyProducts: 1 }, { hasOwnDomain: false }, { hasOrder: false }, { productsWithoutGst: 2 }]) {
      const r = computeStoreReadiness({ ...done, ...gap });
      expect([r.canGoLive, r.score < 100]).toEqual([true, true]);
    }
    expect(computeStoreReadiness({ ...done, onlyTestPayments: true }).checks.find((x) => x.id === "payment_method")?.note).toMatch(/no real money/);
  });
});
