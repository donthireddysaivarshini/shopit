import { describe, expect, it } from "vitest";
import { classifyHost } from "@/lib/hosts";
import { buildSecurityHeadersForHost } from "@/lib/security-headers";
import { toGoogle, toMeta, type TrackEvent } from "@/lib/tracking/events";
import { isConfirmationPath, isSensitivePath } from "@/lib/tracking/providers";

describe("events for outside services", () => {
  const item = { id: "v1", name: "Saree", variant: "Red / M", brand: "Loom", category: "Sarees", priceInPaise: 149950, quantity: 2 };
  it("use the names and rupee values Google and Meta expect", () => {
    const order: TrackEvent = { type: "order_placed", orderNumber: "SC-1", eventId: "purchase:o1", items: [item], valueInPaise: 304900, taxInPaise: 14519, shippingInPaise: 5000, coupon: null };
    expect(toGoogle(order)).toEqual({ name: "purchase", params: { transaction_id: "SC-1", currency: "INR", value: 3049, tax: 145.19, shipping: 50, items: [{ item_id: "v1", item_name: "Saree", item_variant: "Red / M", item_brand: "Loom", item_category: "Sarees", price: 1499.5, quantity: 2 }] } });
    expect(toMeta(order)).toMatchObject({ name: "Purchase", eventId: "purchase:o1", params: { value: 3049, currency: "INR", content_ids: ["v1"] } });
    expect(toGoogle({ type: "cart_item_added", item }).params).toMatchObject({ value: 2999 });
    expect(toMeta({ type: "cart_viewed", items: [item], valueInPaise: 1 })).toBeNull();
  });

  it("stay away from checkout, accounts and orders; the browser enforces it there (AC-INT-02)", () => {
    for (const p of ["/checkout", "/account", "/account/login", "/track", "/order/o1/confirmation"]) expect(isSensitivePath(p), p).toBe(true);
    for (const p of ["/", "/cart", "/products/checkout-dress", "/pages/account-help", "/orders-info"]) expect(isSensitivePath(p), p).toBe(false);
    expect([isConfirmationPath("/order/o1/confirmation"), isConfirmationPath("/order/o1")]).toEqual([true, false]);
    const scripts = (own: boolean) => buildSecurityHeadersForHost(classifyHost("shop.example.com"), "production", false, own, "n").find((h) => h.key === "Content-Security-Policy")!.value.split("; ").find((d) => d.startsWith("script-src"));
    expect(scripts(true)).toBe("script-src 'self' 'nonce-n'");
    expect(scripts(false)).toContain("strict-dynamic");
  });
});
