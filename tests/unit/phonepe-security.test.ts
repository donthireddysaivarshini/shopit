import { describe, expect, it, vi } from "vitest";
import { buildChecksum, verifyChecksum } from "@/lib/phonepe/checksum";
import { getPhonePeConfig } from "@/lib/phonepe/config";
import { simulatePhonePeAction } from "@/lib/actions/phonepe-mock-actions";

describe("PhonePe security hardening (Phase 1)", () => {
  it("verifies checksums using constant-time comparison and checks saltIndex", () => {
    const payload = Buffer.from(JSON.stringify({ ok: true })).toString("base64");
    const checksum = buildChecksum(payload, "secret-key", "1");

    expect(verifyChecksum(payload, "secret-key", checksum, "1")).toBe(true);
    expect(verifyChecksum(payload, "secret-key", checksum, "2")).toBe(false);
    expect(verifyChecksum(payload, "wrong-key", checksum, "1")).toBe(false);
    expect(verifyChecksum(payload, "secret-key", "invalidformat", "1")).toBe(false);
  });

  it("fails fast in production if PHONEPE_MERCHANT_ID or PHONEPE_SALT_KEY is missing", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PHONEPE_ENV", "mock");
    vi.stubEnv("PHONEPE_MERCHANT_ID", "");
    vi.stubEnv("PHONEPE_SALT_KEY", "");

    expect(() => getPhonePeConfig()).toThrow();
  });

  it("allows mock mode only in non-production when PHONEPE_ENV=mock", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("PHONEPE_ENV", "mock");
    vi.stubEnv("PHONEPE_MERCHANT_ID", "");

    const cfg = getPhonePeConfig();
    expect(cfg.isMock).toBe(true);
  });

  it("blocks simulatePhonePeAction in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const fd = new FormData();
    fd.set("purpose", "order");
    fd.set("outcome", "success");
    fd.set("amount", "1000");
    fd.set("callbackUrl", "https://evil.example.com/hook");
    fd.set("redirectUrl", "https://evil.example.com");

    await expect(simulatePhonePeAction(fd)).rejects.toThrow(/disabled/i);
  });
});
