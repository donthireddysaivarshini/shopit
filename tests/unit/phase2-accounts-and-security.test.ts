import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCapturedEmails, getCapturedEmails, sendEmailVerificationCode } from "@/lib/email/provider";
import { getOtpProvider } from "@/lib/otp";
import { canAcceptStaffInvite, sanitizeCallbackUrl } from "@/lib/auth-guards";

describe("Phase 2: Email OTP, callbackUrl safety & staff invite guards", () => {
  beforeEach(() => {
    clearCapturedEmails();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("routes email OTPs through EmailProvider and sends the 6-digit code", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("RESEND_API_KEY", "");

    const provider = getOtpProvider("merchant@example.com");
    const res = await provider.send("merchant@example.com", "654321", "MERCHANT_VERIFY");

    expect(res).toEqual({ delivered: true, channel: "email" });
    expect(getCapturedEmails()).toHaveLength(1);
    expect(getCapturedEmails()[0]?.text).toContain("654321");
  });

  it("does not report OTP email delivery as successful when provider fails (Rule 8)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_EXPOSE_TOKENS", "false");
    vi.stubEnv("RESEND_API_KEY", "");

    const emailRes = await sendEmailVerificationCode({
      to: "merchant@example.com",
      code: "112233",
      purpose: "MERCHANT_VERIFY",
    });
    expect(emailRes.ok).toBe(false);

    const otpRes = await getOtpProvider("merchant@example.com").send(
      "merchant@example.com",
      "112233",
      "MERCHANT_VERIFY"
    );
    expect(otpRes).toEqual({ delivered: false, channel: "email" });
  });

  it("refuses MockOtpProvider success in production without DEV_EXPOSE_TOKENS", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_EXPOSE_TOKENS", "false");
    vi.stubEnv("MSG91_AUTH_KEY", "");

    const res = await getOtpProvider("+919876543210").send("+919876543210", "999888", "MERCHANT_LOGIN");
    expect(res).toEqual({ delivered: false, channel: "mock" });
  });

  it("blocks open redirects in callbackUrl and preserves safe relative paths", () => {
    expect(sanitizeCallbackUrl("/dashboard/stores/abc")).toBe("/dashboard/stores/abc");
    expect(sanitizeCallbackUrl("//evil.example.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("https://evil.example.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("javascript:alert(1)")).toBe("/dashboard");
    expect(sanitizeCallbackUrl("/\\evil.example.com")).toBe("/dashboard");
    expect(sanitizeCallbackUrl(null)).toBe("/dashboard");
  });

  it("rejects revoked, accepted, expired, and email-mismatched staff invites", () => {
    const now = new Date("2026-12-27T12:00:00Z");
    const future = new Date("2026-12-30T12:00:00Z");
    const past = new Date("2026-12-20T12:00:00Z");

    expect(canAcceptStaffInvite({ invite: null, userEmail: "a@b.com", now }).ok).toBe(false);
    expect(
      canAcceptStaffInvite({
        invite: { email: "a@b.com", revokedAt: now, acceptedAt: null, expiresAt: future },
        userEmail: "a@b.com",
        now,
      }).ok
    ).toBe(false);
    expect(
      canAcceptStaffInvite({
        invite: { email: "a@b.com", revokedAt: null, acceptedAt: now, expiresAt: future },
        userEmail: "a@b.com",
        now,
      }).ok
    ).toBe(false);
    expect(
      canAcceptStaffInvite({
        invite: { email: "a@b.com", revokedAt: null, acceptedAt: null, expiresAt: past },
        userEmail: "a@b.com",
        now,
      }).ok
    ).toBe(false);
    expect(
      canAcceptStaffInvite({
        invite: { email: "a@b.com", revokedAt: null, acceptedAt: null, expiresAt: future },
        userEmail: "other@b.com",
        now,
      }).ok
    ).toBe(false);
    expect(
      canAcceptStaffInvite({
        invite: { email: "a@b.com", revokedAt: null, acceptedAt: null, expiresAt: future },
        userEmail: " A@B.COM ",
        now,
      })
    ).toEqual({ ok: true });
  });
});
