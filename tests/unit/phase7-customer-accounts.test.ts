import { describe, expect, it } from "vitest";
import {
  buildCustomerScopeKey,
  mergeGuestCartItems,
  mergeGuestWishlist,
  normalizeCustomerEmail,
} from "@/lib/customers/identity";

describe("Phase 7: Store-scoped customer identity & cart/wishlist merge", () => {
  it("normalizes valid emails and isolates identical emails across stores (AC-CUS-01)", () => {
    expect(normalizeCustomerEmail("  Asha@Example.COM ")).toBe("asha@example.com");
    expect(normalizeCustomerEmail("not-an-email")).toBeNull();

    const keyA = buildCustomerScopeKey("store_a", "asha@example.com");
    const keyB = buildCustomerScopeKey("store_b", "asha@example.com");
    expect(keyA).not.toBe(keyB);
  });

  it("merges guest and account cart items with variant deduplication and safe quantity caps", () => {
    const merged = mergeGuestCartItems(
      [
        { productId: "p1", variantId: "v1", quantity: 2 },
        { productId: "p2", variantId: null, quantity: 10 },
      ],
      [
        { productId: "p1", variantId: "v1", quantity: 3 },
        { productId: "p1", variantId: "v2", quantity: 1 },
      ],
      10
    );

    expect(merged).toEqual([
      { productId: "p1", variantId: "v1", quantity: 5 },
      { productId: "p1", variantId: "v2", quantity: 1 },
      { productId: "p2", variantId: null, quantity: 10 },
    ]);
  });

  it("merges wishlists cleanly without duplicates", () => {
    expect(mergeGuestWishlist(["p2", "p3", "p1"], ["p1", "p4"])).toEqual(["p1", "p4", "p2", "p3"]);
  });
});
