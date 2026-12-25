import { describe, expect, it } from "vitest";
import { createShopperToken, verifyShopperToken } from "@/lib/shopper-auth";
import { mergeCartLines } from "@/lib/cart";

describe("Shopper session isolation (SEC-06) & cart merge (Unit)", () => {
  it("accepts a valid token only for its issuing storeId", () => {
    const token = createShopperToken({
      customerId: "cust_123",
      storeId: "store_alpha",
      phone: "+919876543210",
    });

    const valid = verifyShopperToken(token, "store_alpha");
    expect(valid).not.toBeNull();
    expect(valid?.sub).toBe("cust_123");
    expect(valid?.aud).toBe("store_alpha");

    // Cross-store token replay MUST be rejected
    expect(verifyShopperToken(token, "store_beta")).toBeNull();
  });

  it("rejects tampered, malformed, and expired tokens", () => {
    const token = createShopperToken({
      customerId: "cust_123",
      storeId: "store_alpha",
      phone: "+919876543210",
    });
    const [payload, sig] = token.split(".");
    expect(verifyShopperToken(`${payload}.${sig}x`, "store_alpha")).toBeNull();
    expect(verifyShopperToken("not-a-valid-token", "store_alpha")).toBeNull();

    const expired = createShopperToken(
      { customerId: "cust_123", storeId: "store_alpha", phone: "+919876543210" },
      -10
    );
    expect(verifyShopperToken(expired, "store_alpha")).toBeNull();
  });

  it("merges guest cart lines into customer lines and caps quantities at 99", () => {
    const merged = mergeCartLines(
      [
        { productId: "p1", variantId: "v1", quantity: 2 },
        { productId: "p2", quantity: 98 },
      ],
      [
        { productId: "p1", variantId: "v1", quantity: 3 },
        { productId: "p2", quantity: 5 },
        { productId: "p3", quantity: 1 },
      ]
    );

    expect(merged).toEqual([
      { productId: "p1", variantId: "v1", quantity: 5 },
      { productId: "p2", quantity: 99 },
      { productId: "p3", quantity: 1 },
    ]);
  });
});
