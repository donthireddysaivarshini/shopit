import { describe, expect, it } from "vitest";
import { buildCustomerExportPayload, redactCustomerPii } from "@/lib/compliance/dpdp";

describe("Phase 17: DPDP export, erasure & tenant-isolation guards", () => {
  const sampleCustomer = {
    id: "cust_12345678",
    storeId: "store_a",
    name: "Priya Sharma",
    email: "priya@example.com",
    phone: "+919876543210",
    addresses: [{ addressLine: "12 MG Road", city: "Bengaluru", pincode: "560001" }],
  };

  it("anonymizes PII while preserving row ID and storeId for financial integrity", () => {
    const erased = redactCustomerPii(sampleCustomer, new Date("2026-12-26T00:00:00Z"));
    expect(erased.id).toBe("cust_12345678");
    expect(erased.storeId).toBe("store_a");
    expect(erased.name).toBe("Deleted Customer");
    expect(erased.email).toMatch(/@redacted\.invalid$/);
    expect(erased.phone).toBeNull();
    expect(erased.addresses).toEqual([]);
  });

  it("exports customer data only for matching storeId and blocks cross-tenant export", () => {
    const exported = buildCustomerExportPayload({
      expectedStoreId: "store_a",
      customer: sampleCustomer,
      orderNumbers: ["ORD-1001"],
      exportedAt: new Date("2026-12-26T00:00:00Z"),
    });
    expect(exported.storeId).toBe("store_a");
    expect(exported.orderNumbers).toEqual(["ORD-1001"]);

    expect(() =>
      buildCustomerExportPayload({
        expectedStoreId: "store_b",
        customer: sampleCustomer,
        orderNumbers: ["ORD-1001"],
      })
    ).toThrow(/Cross-tenant export blocked/i);
  });
});
