import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyHost, isPlatformHost, isStoreHost, normalizeHost } from "@/lib/hosts";
import { storefrontPath } from "@/lib/storefront-url";
import { isReservedSubdomain } from "@/lib/store-resolution";

describe("Phase 1: Host classification, normalization & clean URLs", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("normalizes uppercase, ports, protocols, and trailing dots", () => {
    expect(normalizeHost("HTTPS://Demo.Shopit.IN:443./path")).toBe("demo.shopit.in");
    expect(normalizeHost("  Shop.Brand.Com:3000 ")).toBe("shop.brand.com");
  });

  it("classifies platform, store subdomain, and custom domain hosts accurately", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "shopit.in");
    vi.stubEnv("STORE_ROOT_DOMAIN", "shopitstores.in");

    expect(classifyHost("shopit.in").kind).toBe("marketing");
    expect(classifyHost("www.shopit.in").kind).toBe("marketing");
    expect(classifyHost("app.shopit.in").kind).toBe("app");
    expect(classifyHost("admin.shopit.in").kind).toBe("admin");
    expect(classifyHost("auth.shopit.in").kind).toBe("auth");
    expect(classifyHost("api.shopit.in").kind).toBe("api");

    const sub = classifyHost("mybrand.shopitstores.in");
    expect(sub).toEqual({ kind: "store_subdomain", hostname: "mybrand.shopitstores.in", subdomain: "mybrand" });
    expect(isStoreHost(sub)).toBe(true);
    expect(isPlatformHost(sub)).toBe(false);

    const custom = classifyHost("www.custombrand.com");
    expect(custom).toEqual({ kind: "custom_domain", hostname: "www.custombrand.com" });
    expect(isStoreHost(custom)).toBe(true);
  });

  it("builds clean root-relative storefront paths and reserves platform subdomains", () => {
    expect(storefrontPath("demo", "/products/kurta")).toBe("/products/kurta");
    expect(storefrontPath("demo", "/")).toBe("/");
    expect(storefrontPath("__preview__s1", "/products/kurta")).toBe("/preview/s1/products/kurta");

    expect(isReservedSubdomain("auth")).toBe(true);
    expect(isReservedSubdomain("billing")).toBe(true);
    expect(isReservedSubdomain("status")).toBe(true);
    expect(isReservedSubdomain("shops")).toBe(true);
    expect(isReservedSubdomain("preview")).toBe(true);
    expect(isReservedSubdomain("mybrand")).toBe(false);
  });
});
