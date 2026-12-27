export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  tags?: Record<string, string>;
};

export type EmailSendResult =
  | { ok: true; provider: string; messageId?: string }
  | { ok: false; provider: string; error: string };

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<EmailSendResult>;
}

const capturedEmails: EmailMessage[] = [];

export function getCapturedEmails(): readonly EmailMessage[] {
  return capturedEmails;
}

export function clearCapturedEmails(): void {
  capturedEmails.length = 0;
}

/**
 * Dev/test email adapter.
 * Strictly refuses to report success in production (AGENTS.md Rule 8) unless
 * DEV_EXPOSE_TOKENS is explicitly enabled for a staging dry-run.
 */
export class LocalCaptureEmailProvider implements EmailProvider {
  readonly name = "LOCAL_CAPTURE";

  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (process.env.NODE_ENV === "production" && process.env.DEV_EXPOSE_TOKENS !== "true") {
      return {
        ok: false,
        provider: this.name,
        error: "Email provider is not configured in production.",
      };
    }
    capturedEmails.push(message);
    if (process.env.NODE_ENV !== "test") {
      console.info(`[EMAIL:LOCAL] to=${message.to} subject="${message.subject}"`);
    }
    return {
      ok: true,
      provider: this.name,
      messageId: `local_${Date.now()}_${capturedEmails.length}`,
    };
  }
}

export class ResendEmailProvider implements EmailProvider {
  readonly name = "RESEND";

  constructor(
    private readonly apiKey: string,
    private readonly fromAddress: string
  ) {}

  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (!this.apiKey || !this.fromAddress) {
      return { ok: false, provider: this.name, error: "Resend API key or EMAIL_FROM is missing." };
    }

    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: this.fromAddress,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
          ...(message.replyTo ? { reply_to: message.replyTo } : {}),
        }),
      });

      if (!response.ok) {
        return {
          ok: false,
          provider: this.name,
          error: `Resend HTTP ${response.status}`,
        };
      }

      const data = (await response.json().catch(() => ({}))) as { id?: string };
      return { ok: true, provider: this.name, messageId: data.id };
    } catch (err) {
      return {
        ok: false,
        provider: this.name,
        error: err instanceof Error ? err.message : "Network error sending email.",
      };
    }
  }
}

export function getPlatformEmailProvider(): EmailProvider {
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const fromAddress = process.env.EMAIL_FROM?.trim() || "Shopit <no-reply@shopit.local>";
  if (resendApiKey) {
    return new ResendEmailProvider(resendApiKey, fromAddress);
  }
  return new LocalCaptureEmailProvider();
}

export async function sendPasswordResetEmail(input: {
  to: string;
  resetUrl: string;
}): Promise<EmailSendResult> {
  const provider = getPlatformEmailProvider();
  return provider.send({
    to: input.to,
    subject: "Reset your Shopit password",
    text: [
      "We received a request to reset your Shopit password.",
      "",
      `Open this link within 30 minutes: ${input.resetUrl}`,
      "",
      "If you did not request this, you can safely ignore this email.",
    ].join("\n"),
    tags: { purpose: "password_reset" },
  });
}

export async function sendStaffInviteEmail(input: {
  to: string;
  storeName: string;
  role: string;
  inviteUrl: string;
}): Promise<EmailSendResult> {
  const provider = getPlatformEmailProvider();
  return provider.send({
    to: input.to,
    subject: `You are invited to join ${input.storeName} on Shopit`,
    text: [
      `You have been invited as ${input.role} on ${input.storeName}.`,
      "",
      `Accept your invitation within 7 days: ${input.inviteUrl}`,
      "",
      "If you were not expecting this invitation, you can ignore this email.",
    ].join("\n"),
    tags: { purpose: "staff_invite" },
  });
}

export async function sendEmailVerificationCode(input: {
  to: string;
  code: string;
  purpose: string;
}): Promise<EmailSendResult> {
  const provider = getPlatformEmailProvider();
  return provider.send({
    to: input.to,
    subject: "Your Shopit verification code",
    text: [
      `Your verification code is: ${input.code}`,
      "",
      `Purpose: ${input.purpose}`,
      "This code expires in 10 minutes. Do not share it with anyone.",
    ].join("\n"),
    tags: { purpose: "email_otp" },
  });
}
