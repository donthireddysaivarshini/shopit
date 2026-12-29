export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  /** Name of the sender; the address stays the platform's own. */
  fromName?: string;
  /** Lets the provider drop a repeated request for the same message. */
  idempotencyKey?: string;
};

export type EmailSendResult =
  | { ok: true; provider: string; messageId?: string }
  | { ok: false; provider: string; error: string; /** True when a later try can succeed. */ retryable: boolean };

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
        retryable: false,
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

/** A store name can hold any sign; in the header of an email only harmless ones may arrive. */
export function withSenderName(from: string, name: string): string {
  const address = from.match(/<([^<>]+)>/)?.[1] ?? from.trim();
  const clean = name.replace(/["<>\\@,;:\r\n\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return clean ? `"${clean}" <${address}>` : from;
}

export class ResendEmailProvider implements EmailProvider {
  readonly name = "RESEND";

  constructor(
    private readonly apiKey: string,
    private readonly fromAddress: string
  ) {}

  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (!this.apiKey || !this.fromAddress) {
      return { ok: false, provider: this.name, error: "Resend API key or EMAIL_FROM is missing.", retryable: false };
    }

    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          ...(message.idempotencyKey ? { "Idempotency-Key": message.idempotencyKey } : {}),
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          from: message.fromName ? withSenderName(this.fromAddress, message.fromName) : this.fromAddress,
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
          retryable: response.status === 429 || response.status >= 500,
        };
      }

      const data = (await response.json().catch(() => ({}))) as { id?: string };
      return { ok: true, provider: this.name, messageId: data.id };
    } catch (err) {
      return {
        ok: false,
        provider: this.name,
        error: err instanceof Error ? err.message : "Network error sending email.",
        retryable: true,
      };
    }
  }
}

/** False only where a message could not reach anyone: production without a provider. */
export function isPlatformEmailConfigured(): boolean {
  return (
    Boolean(process.env.RESEND_API_KEY?.trim()) ||
    process.env.NODE_ENV !== "production" ||
    process.env.DEV_EXPOSE_TOKENS === "true"
  );
}

export function getPlatformEmailProvider(): EmailProvider {
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const fromAddress = process.env.EMAIL_FROM?.trim() || "Shopit <no-reply@shopit.local>";
  if (resendApiKey) {
    return new ResendEmailProvider(resendApiKey, fromAddress);
  }
  return new LocalCaptureEmailProvider();
}
