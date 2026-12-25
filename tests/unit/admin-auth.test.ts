import { describe, expect, it } from "vitest";
import { createAdminToken, generateTotpCode, verifyAdminToken, verifyTotpCode } from "@/lib/admin-auth";
import { createShopperToken } from "@/lib/shopper-auth";

describe("Phase 18 Super-Admin Auth Isolation (SEC-07) & TOTP (Unit)", () => {
  it("verifies admin tokens and rejects shopper/tampered tokens (SEC-07)", () => {
    const adminToken = createAdminToken("adm_1", "SUPER_ADMIN");
    const parsed = verifyAdminToken(adminToken);
    expect(parsed).not.toBeNull();
    expect(parsed?.sub).toBe("adm_1");
    expect(parsed?.aud).toBe("shopit_admin");

    const shopperToken = createShopperToken({ customerId: "c1", storeId: "s1", phone: "+919876543210" });
    expect(verifyAdminToken(shopperToken)).toBeNull();
    expect(verifyAdminToken(`${adminToken}tamper`)).toBeNull();
  });

  it("generates and verifies RFC 6238 TOTP 6-digit codes", () => {
    const secret = "JBSWY3DPEHPK3PXP";
    const now = 1700000000000;
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, "000000", now)).toBe(false);
  });
});
