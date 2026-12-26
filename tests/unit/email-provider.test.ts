import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearCapturedEmails,
  getCapturedEmails,
  getPlatformEmailProvider,
  LocalCaptureEmailProvider,
  ResendEmailProvider,
  sendPasswordResetEmail,
} from "@/lib/email/provider";

describe("Phase 2: Platform EmailProvider adapter", () => {
  beforeEach(() => {
    clearCapturedEmails();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("captures emails in non-production environments", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("RESEND_API_KEY", "");

    const res = await sendPasswordResetEmail({
      to: "merchant@example.com",
      resetUrl: "http://localhost:3000/reset-password?token=abc",
    });

    expect(res.ok).toBe(true);
    expect(res.provider).toBe("LOCAL_CAPTURE");
    expect(getCapturedEmails()).toHaveLength(1);
    expect(getCapturedEmails()[0]?.to).toBe("merchant@example.com");
  });

  it("refuses to report mock success in production (Rule 8)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_EXPOSE_TOKENS", "false");

    const provider = new LocalCaptureEmailProvider();
    const res = await provider.send({
      to: "merchant@example.com",
      subject: "Test",
      text: "Hello",
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/not configured in production/i);
    }
    expect(getCapturedEmails()).toHaveLength(0);
  });

  it("selects ResendEmailProvider when RESEND_API_KEY is configured and sends proper payload", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key_123");
    vi.stubEnv("EMAIL_FROM", "Shopit <noreply@example.com>");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "msg_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const provider = getPlatformEmailProvider();
    expect(provider).toBeInstanceOf(ResendEmailProvider);

    const res = await provider.send({
      to: "owner@example.com",
      subject: "Verify",
      text: "Your code is 123456",
    });

    expect(res).toEqual({ ok: true, provider: "RESEND", messageId: "msg_123" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init?.headers as Record<string, string>)?.Authorization).toBe("Bearer re_test_key_123");
  });
});
