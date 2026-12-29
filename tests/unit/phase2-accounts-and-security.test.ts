import { afterEach, describe, expect, it, vi } from "vitest";
import { getOtpProvider } from "@/lib/otp";
import { sanitizeCallbackUrl } from "@/lib/auth-guards";

describe("Phase 2: Email OTP, callbackUrl safety & staff invite guards", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("does not claim a code was sent when no provider is set up in production (Rule 8)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_EXPOSE_TOKENS", "false");
    vi.stubEnv("RESEND_API_KEY", "");
    const res = await getOtpProvider("merchant@example.com").send(
      "merchant@example.com", "112233", "MERCHANT_VERIFY", "challenge", new Date(Date.now() + 60_000)
    );
    expect(res).toEqual({ delivered: false, channel: "email" });
  });

  it("refuses MockOtpProvider success in production without DEV_EXPOSE_TOKENS", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_EXPOSE_TOKENS", "false");
    vi.stubEnv("MSG91_AUTH_KEY", "");

    const res = await getOtpProvider("+919876543210").send("+919876543210", "999888", "MERCHANT_LOGIN", "challenge", new Date());
    expect(res).toEqual({ delivered: false, channel: "mock" });
  });

  it("blocks open redirects in callbackUrl and preserves safe relative paths", () => {
    expect(sanitizeCallbackUrl("/dashboard/stores/abc")).toBe("/dashboard/stores/abc");
    expect(sanitizeCallbackUrl("//evil.example.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("https://evil.example.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("javascript:alert(1)")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("/\\evil.example.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("/preview/s1")).toBe("/preview/s1");
    expect(sanitizeCallbackUrl("/dashboardx")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("/api/auth/signout")).toBe("/dashboard");
    expect(sanitizeCallbackUrl(null)).toBe("/dashboard");
  });
});
