import { describe, expect, it } from "vitest";
import { buildSecurityHeadersForHost } from "@/lib/security-headers";
import { shouldUseInternalStorefrontPrefix, storefrontPath } from "@/lib/storefront-url";

describe("Phase 1: Per-host security headers, CSP & clean URL defaults", () => {
  it("sets DENY framing on admin/auth/app hosts and SAMEORIGIN on store hosts", () => {
    const adminHeaders = Object.fromEntries(
      buildSecurityHeadersForHost({ kind: "admin", hostname: "admin.shopit.in" }, "production").map((h) => [
        h.key,
        h.value,
      ])
    );
    expect(adminHeaders["X-Frame-Options"]).toBe("DENY");
    expect(adminHeaders["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(adminHeaders["Strict-Transport-Security"]).toContain("includeSubDomains");

    const storeHeaders = Object.fromEntries(
      buildSecurityHeadersForHost(
        { kind: "custom_domain", hostname: "shop.brand.com" },
        "production"
      ).map((h) => [h.key, h.value])
    );
    expect(storeHeaders["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(storeHeaders["Content-Security-Policy"]).toContain("frame-ancestors 'self'");
    expect(storeHeaders["Strict-Transport-Security"]).toBe("max-age=63072000");
  });

  it("emits clean URLs in production and preserves /storefront/<slug> in development", () => {
    expect(shouldUseInternalStorefrontPrefix("production")).toBe(false);
    expect(shouldUseInternalStorefrontPrefix("development")).toBe(true);

    expect(storefrontPath("demo", "/products/kurta", false)).toBe("/products/kurta");
    expect(storefrontPath("demo", "/cart", false)).toBe("/cart");
    expect(storefrontPath("demo", "/cart", true)).toBe("/storefront/demo/cart");
  });
});
