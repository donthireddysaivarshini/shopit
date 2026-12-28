import { describe, expect, it } from "vitest";
import { buildSecurityHeadersForHost } from "@/lib/security-headers";
import { merchantHref, storefrontPath } from "@/lib/storefront-url";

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

  it("lets only the merchant preview be framed on the dashboard host", () => {
    const app = { kind: "app", hostname: "app.shopit.in" } as const;
    const value = (framable: boolean) =>
      buildSecurityHeadersForHost(app, "production", framable).find((h) => h.key === "Content-Security-Policy")?.value;
    expect(value(false)).toContain("frame-ancestors 'none'");
    expect(value(true)).toContain("frame-ancestors 'self'");
  });

  it("always emits clean storefront links, and keeps preview links inside the preview", () => {
    expect(storefrontPath("demo", "/cart")).toBe("/cart");
    expect(storefrontPath("__customdomain__shop.brand.com", "/")).toBe("/");
    expect(storefrontPath("__preview__s1")).toBe("/preview/s1");
    expect(storefrontPath("__preview__s1", "/cart")).toBe("/preview/s1/cart");
  });

  it("repairs links that merchants saved in the old form and never leaves the site through them", () => {
    expect(merchantHref("demo", "/storefront/demo/pages/about")).toBe("/pages/about");
    expect(merchantHref("demo", "/storefront/demo")).toBe("/");
    expect(merchantHref("demo", "/pages/about")).toBe("/pages/about");
    expect(merchantHref("demo", "https://example.com/x")).toBe("https://example.com/x");
    expect(merchantHref("demo", "//evil.example")).toBe("/");
    expect(merchantHref("demo", "javascript:alert(1)")).toBe("/");
  });
});
