import { afterEach, describe, expect, it, vi } from "vitest";
import { adminMay, createAdminToken, generateTotpCode, hashRecoveryCode, newRecoveryCodes, newTotpSecret, renewedAdminCookie, verifyAdminToken, verifyTotpCode } from "@/lib/admin-auth";
import { hasStorePermission } from "@/lib/rbac";
import { createShopperToken } from "@/lib/shopper-auth";
import { hasSupportCookie } from "@/lib/support-view";

describe("Sign-in of the Shopit team (SEC-07, AC-ADM-01)", () => {
  afterEach(() => vi.useRealTimers());

  it("accepts only its own, unchanged tokens, each for its own purpose", () => {
    const token = createAdminToken("adm_1");
    expect(verifyAdminToken(token)?.sub).toBe("adm_1");
    for (const bad of [createShopperToken({ customerId: "c1", storeId: "s1", sessionVersion: 1 }), `${token}x`, `${token}.x`, "", null]) expect(verifyAdminToken(bad)).toBeNull();
    // Password alone, or a support view, is never a full session.
    expect(verifyAdminToken(createAdminToken("adm_1", "shopit_admin_enrol"))).toBeNull();
    expect(verifyAdminToken(createAdminToken("x", "shopit_support_view"))).toBeNull();
    expect(hasSupportCookie(token)).toBe(false);
  });

  it("ends after 30 minutes without use and after 8 hours in any case", () => {
    vi.useFakeTimers({ now: new Date("2027-01-01T00:00:00Z") });
    let value = createAdminToken("adm_1");
    vi.advanceTimersByTime(31 * 60_000);
    expect(verifyAdminToken(value)).toBeNull();
    value = createAdminToken("adm_1");
    for (let minutes = 0; minutes < 8 * 60 - 20; minutes += 20) {
      vi.advanceTimersByTime(20 * 60_000);
      value = renewedAdminCookie(value)!.value;
    }
    vi.advanceTimersByTime(21 * 60_000);
    expect(renewedAdminCookie(value)).toBeNull();
  });

  it("makes and checks codes of the standard", () => {
    // RFC 6238, appendix B, SHA-1, last six digits.
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect([59, 1111111109, 1234567890, 20000000000].map((t) => generateTotpCode(secret, t * 1000))).toEqual(["287082", "081804", "005924", "353130"]);
    const own = newTotpSecret();
    expect(own).toMatch(/^[A-Z2-7]{32}$/);
    const now = 1_700_000_000_000;
    expect(verifyTotpCode(own, generateTotpCode(own, now - 30_000), now)).toBe(true);
    expect(verifyTotpCode(own, generateTotpCode(own, now - 120_000), now)).toBe(false);
    expect(verifyTotpCode(own, "12345", now)).toBe(false);
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(hashRecoveryCode(codes[0].toLowerCase().replaceAll("-", " "))).toBe(hashRecoveryCode(codes[0]));
  });

  it("gives each role only its part, and support nothing that changes a store", () => {
    expect([adminMay("SUPPORT", "STORES"), adminMay("SUPPORT", "MONEY"), adminMay("SUPPORT", "PLATFORM"), adminMay("FINANCE", "STORES"), adminMay("FINANCE", "MONEY"), adminMay("SUPER_ADMIN", "PLATFORM"), adminMay("nobody", "READ")]).toEqual([true, false, false, false, true, true, false]);
    for (const p of ["CATALOG_WRITE", "ORDERS_FULFILL", "SETTINGS_WRITE", "INTEGRATIONS_READ", "BILLING_MANAGE", "STAFF_MANAGE"] as const) expect(hasStorePermission("SUPPORT", p)).toBe(false);
  });
});
