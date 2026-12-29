import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeCustomerEmail, splitName } from "@/lib/customers/identity";
import { safeReturnTo } from "@/lib/customers/return-to";
import { withSenderName } from "@/lib/email/provider";
import { createShopperToken, getShopperCookieName, renewedShopperCookies, verifyShopperToken } from "@/lib/shopper-auth";

describe("Shopper sessions and identity (Phase 7)", () => {
  afterEach(() => vi.unstubAllEnvs());
  const DAY = 86_400;

  it("returns only to pages of the store", () => {
    for (const path of ["/", "/checkout", "/cart?x=1", "/products/blue-kurta", "/account/orders/OD-1", "/wishlist"]) expect(safeReturnTo(path), path).toBe(path);
    for (const path of [null, "", "https://evil.test", "//evil.test", "/\\evil.test", "/checkout\\@evil.test", "/products//evil.test", "javascript:alert(1)", "/dashboard", "/api/x", "/accountant", "/account/login?returnTo=/account", "/checkout\nSet-Cookie: a=b"]) {
      expect(safeReturnTo(path), String(path)).toBe("/account");
    }
  });

  it("the cookie of a live shop works on one host only", () => {
    expect(getShopperCookieName("s1")).toBe("shopper_s1");
    vi.stubEnv("NODE_ENV", "production");
    expect(getShopperCookieName("s1")).toBe("__Host-shopper_s1");
  });

  it("renews a session in use once a day, and never another store's or a broken one", () => {
    const make = (ttl: number) => createShopperToken({ customerId: "c1", storeId: "s1", sessionVersion: 4 }, ttl);
    expect(renewedShopperCookies([{ name: "shopper_s1", value: make(30 * DAY) }])).toEqual([]);
    const [renewed] = renewedShopperCookies([{ name: "shopper_s1", value: make(10 * DAY) }, { name: "shopper_s2", value: make(10 * DAY) }, { name: "shopper_s1", value: "x.y" }, { name: "other", value: make(DAY) }]);
    const claims = verifyShopperToken(renewed.value, "s1")!;
    expect(claims).toMatchObject({ sub: "c1", aud: "s1", v: 4 });
    expect(claims.exp - Date.now() / 1000).toBeGreaterThan(29 * DAY);
    expect(renewedShopperCookies([{ name: "shopper_s2", value: make(10 * DAY) }])).toEqual([]);
    expect(renewedShopperCookies([{ name: "shopper_s1", value: make(-5) }])).toEqual([]);
  });

  it("reads emails and names", () => {
    expect(normalizeCustomerEmail("  Asha@Example.COM ")).toBe("asha@example.com");
    for (const bad of ["", "asha", "a@b", "a b@c.de", "a@b.c<script>", `${"x".repeat(250)}@b.co`]) expect(normalizeCustomerEmail(bad), bad).toBeNull();
    expect(splitName("  Asha  Devi Rao ")).toEqual({ firstName: "Asha", lastName: "Devi Rao" });
    expect(splitName(" ")).toEqual({ firstName: null, lastName: null });
  });

  it("a store name cannot change the header of an email", () => {
    expect(withSenderName("Shopit <no-reply@shopit.in>", "Kora Studio")).toBe('"Kora Studio" <no-reply@shopit.in>');
    const bad = withSenderName("no-reply@shopit.in", 'Bank" <ceo@bank.in>\r\nBcc: all@x.in');
    expect(bad).not.toMatch(/[\r\n]/);
    expect(bad.match(/[<>@]/g)).toEqual(["<", "@", ">"]);
    expect(withSenderName("no-reply@shopit.in", '"<>')).toBe("no-reply@shopit.in");
  });
});
