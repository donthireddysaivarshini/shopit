import { createHash, timingSafeEqual } from "node:crypto";
import { GatewayAuthError, GatewayRejectedError, gatewayFetch } from "@/lib/payments/http";
import type {
  CreateGatewayOrderInput,
  CreateGatewayOrderResult,
  GatewayRefundInput,
  GatewayRefundResult,
  GatewayStatusResult,
  PaymentProvider,
  PhonePeV2Credentials,
  VerifiedWebhookEvent,
} from "@/lib/payments/types";

function getPhonePeV2BaseUrl(env?: "SANDBOX" | "PRODUCTION"): string {
  return env === "PRODUCTION"
    ? "https://api.phonepe.com/apis/pg"
    : "https://api-preprod.phonepe.com/apis/pg-sandbox";
}

function getPhonePeOAuthUrl(env?: "SANDBOX" | "PRODUCTION"): string {
  return env === "PRODUCTION"
    ? "https://api.phonepe.com/apis/identity-manager/v1/oauth/token"
    : "https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token";
}

export function verifyPhonePeV2WebhookAuth(
  authHeader: string | null,
  username: string,
  password: string
): boolean {
  if (!authHeader || !username || !password) return false;
  const expected = createHash("sha256").update(`${username}:${password}`).digest("hex");
  const candidate = authHeader.replace(/^SHA256\s+/i, "").trim().toLowerCase();
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Login tokens per account, in the memory of this process only. */
const TOKENS = new Map<string, { token: string; until: number }>();

export class PhonePeV2PaymentProvider implements PaymentProvider {
  readonly providerKey = "PHONEPE" as const;

  constructor(private readonly creds: PhonePeV2Credentials) {}

  private async fetchAccessToken(): Promise<string> {
    const { clientId, clientVersion, clientSecret, environment } = this.creds;
    const key = createHash("sha256").update([environment, clientId, clientVersion, clientSecret].join("\n")).digest("hex");
    const known = TOKENS.get(key);
    if (known && known.until > Date.now()) return known.token;
    const raw = await gatewayFetch<{ access_token?: string; expires_at?: number }>("PhonePe", getPhonePeOAuthUrl(environment), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_version: clientVersion, client_secret: clientSecret, grant_type: "client_credentials" }).toString(),
    });
    if (!raw.access_token) throw new Error("PhonePe OAuth response missing access_token.");
    // Kept until two minutes before its end ("expires_at" is in seconds).
    if (raw.expires_at) TOKENS.set(key, { token: raw.access_token, until: raw.expires_at * 1000 - 120_000 });
    return raw.access_token;
  }

  private async call<T>(path: string, body?: unknown): Promise<T> {
    return gatewayFetch<T>("PhonePe", `${getPhonePeV2BaseUrl(this.creds.environment)}${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `O-Bearer ${await this.fetchAccessToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    const raw = await this.call<{ orderId?: string; redirectUrl?: string }>("/checkout/v2/pay", {
      merchantOrderId: input.merchantTransactionId, amount: input.amountInPaise,
      ...(input.expiresInSeconds ? { expireAfter: Math.min(3600, Math.max(300, Math.floor(input.expiresInSeconds))) } : {}),
      paymentFlow: { type: "PG_CHECKOUT", merchantUrls: { redirectUrl: input.redirectUrl } },
    });
    if (!raw.redirectUrl) throw new Error("PhonePe v2 response missing redirectUrl.");
    return { providerOrderId: raw.orderId ?? input.merchantTransactionId, redirectUrl: raw.redirectUrl, raw };
  }

  async verifyWebhook(input: {
    rawBody: string;
    headers: Headers;
    webhookSecret?: string | null;
  }): Promise<VerifiedWebhookEvent | null> {
    const authHeader = input.headers.get("authorization");
    const ok = verifyPhonePeV2WebhookAuth(
      authHeader,
      this.creds.webhookUsername ?? "",
      this.creds.webhookPassword ?? ""
    );
    if (!ok) return null;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(input.rawBody) as Record<string, unknown>;
    } catch {
      return null;
    }

    const eventType = typeof parsed.event === "string" ? parsed.event : "";
    const p = (parsed.payload ?? {}) as { orderId?: string; merchantOrderId?: string; originalMerchantOrderId?: string; merchantRefundId?: string; refundId?: string; state?: string; amount?: number; paymentDetails?: { transactionId?: string }[] };
    const isRefund = eventType.startsWith("pg.refund.") && p.refundId;
    return {
      eventId: `${eventType}:${p.refundId ?? p.orderId ?? p.merchantOrderId ?? "unknown"}:${p.state ?? "UNKNOWN"}`,
      eventType, merchantTransactionId: p.merchantOrderId ?? "", providerOrderId: p.orderId, providerPaymentId: p.paymentDetails?.[0]?.transactionId, amountInPaise: p.amount, currency: "INR",
      status: p.state === "COMPLETED" ? "COMPLETED" : p.state === "FAILED" ? "FAILED" : "PENDING",
      ...(isRefund ? { refund: { providerRefundId: p.refundId!, idempotencyKey: p.merchantRefundId, status: p.state === "COMPLETED" ? "PROCESSED" as const : p.state === "FAILED" ? "FAILED" as const : "PENDING" as const } } : {}),
      raw: parsed,
    };
  }

  private toRefund(raw: { refundId?: string; state?: string }, key: string): GatewayRefundResult {
    return { providerRefundId: raw.refundId ?? key, status: raw.state === "COMPLETED" ? "PROCESSED" : raw.state === "FAILED" ? "FAILED" : "PENDING", raw };
  }

  async refund(input: GatewayRefundInput): Promise<GatewayRefundResult> {
    return this.toRefund(
      await this.call("/payments/v2/refund", { merchantRefundId: input.idempotencyKey, originalMerchantOrderId: input.merchantTransactionId, amount: input.amountInPaise }), input.idempotencyKey
    );
  }

  async fetchRefund(input: { idempotencyKey: string }): Promise<GatewayRefundResult> {
    return this.toRefund(await this.call(`/payments/v2/refund/${encodeURIComponent(input.idempotencyKey)}/status`), input.idempotencyKey);
  }

  async fetchStatus(input: { merchantTransactionId: string }): Promise<GatewayStatusResult> {
    const raw = await this.call<{ state?: string; amount?: number | string; errorCode?: string; paymentDetails?: { transactionId?: string; paymentMode?: string }[] }>(
      `/checkout/v2/order/${encodeURIComponent(input.merchantTransactionId)}/status`
    );
    const mode = raw.paymentDetails?.[0]?.paymentMode;
    return {
      status: raw.state === "COMPLETED" ? "COMPLETED" : raw.state === "FAILED" ? "FAILED" : "PENDING",
      providerPaymentId: raw.paymentDetails?.[0]?.transactionId, amountInPaise: raw.amount === undefined ? undefined : Number(raw.amount),
      currency: "INR", // PhonePe takes rupees only and does not name the currency.
      method: mode?.startsWith("UPI") ? "upi" : mode === "NET_BANKING" ? "netbanking" : mode?.toLowerCase(), failureCode: raw.errorCode,
    };
  }

  async testConnection(): Promise<{ ok: boolean; message: string; unreachable?: boolean }> {
    try {
      await this.fetchAccessToken();
      return { ok: true, message: "PhonePe accepted your keys." };
    } catch (err) {
      if (err instanceof GatewayAuthError || err instanceof GatewayRejectedError) return { ok: false, message: "PhonePe refused these keys. Copy the Client ID, Client Secret and Client Version again." };
      return { ok: false, unreachable: true, message: "PhonePe did not answer. Please try again in a few minutes." };
    }
  }
}
