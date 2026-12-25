import { createHash, timingSafeEqual } from "node:crypto";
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

export class PhonePeV2PaymentProvider implements PaymentProvider {
  readonly providerKey = "PHONEPE" as const;

  constructor(private readonly creds: PhonePeV2Credentials) {}

  private async fetchAccessToken(): Promise<string> {
    const body = new URLSearchParams({
      client_id: this.creds.clientId,
      client_version: this.creds.clientVersion,
      client_secret: this.creds.clientSecret,
      grant_type: "client_credentials",
    });

    const res = await fetch(getPhonePeOAuthUrl(this.creds.environment), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(`PhonePe OAuth token failed with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as { access_token?: string };
    if (!raw.access_token) throw new Error("PhonePe OAuth response missing access_token.");
    return raw.access_token;
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    const token = await this.fetchAccessToken();
    const res = await fetch(`${getPhonePeV2BaseUrl(this.creds.environment)}/checkout/v2/pay`, {
      method: "POST",
      headers: {
        Authorization: `O-Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        merchantOrderId: input.merchantTransactionId,
        amount: input.amountInPaise,
        paymentFlow: {
          type: "PG_CHECKOUT",
          merchantUrls: { redirectUrl: input.redirectUrl },
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`PhonePe v2 createOrder failed with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as { orderId?: string; redirectUrl?: string };
    if (!raw.redirectUrl) throw new Error("PhonePe v2 response missing redirectUrl.");
    return {
      providerOrderId: raw.orderId ?? input.merchantTransactionId,
      redirectUrl: raw.redirectUrl,
      raw,
    };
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

    const eventType = typeof parsed.event === "string" ? parsed.event : "checkout.order.updated";
    const payload = (parsed.payload ?? {}) as {
      orderId?: string;
      merchantOrderId?: string;
      state?: string;
      amount?: number;
      paymentDetails?: Array<{ transactionId?: string }>;
    };
    const merchantTransactionId = payload.merchantOrderId ?? "";
    if (!merchantTransactionId) return null;

    const status: VerifiedWebhookEvent["status"] =
      payload.state === "COMPLETED" ? "COMPLETED" : payload.state === "FAILED" ? "FAILED" : "PENDING";

    return {
      eventId: `${eventType}:${payload.orderId ?? merchantTransactionId}:${payload.state ?? "UNKNOWN"}`,
      eventType,
      merchantTransactionId,
      providerOrderId: payload.orderId,
      providerPaymentId: payload.paymentDetails?.[0]?.transactionId,
      amountInPaise: payload.amount,
      status,
      raw: parsed,
    };
  }

  async refund(input: GatewayRefundInput): Promise<GatewayRefundResult> {
    const token = await this.fetchAccessToken();
    const res = await fetch(`${getPhonePeV2BaseUrl(this.creds.environment)}/payments/v2/refund`, {
      method: "POST",
      headers: {
        Authorization: `O-Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        merchantRefundId: input.idempotencyKey,
        originalMerchantOrderId: input.providerPaymentId,
        amount: input.amountInPaise,
      }),
    });
    if (!res.ok) {
      throw new Error(`PhonePe v2 refund failed with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as { refundId?: string; state?: string };
    return {
      providerRefundId: raw.refundId ?? input.idempotencyKey,
      status: raw.state === "COMPLETED" ? "PROCESSED" : "PENDING",
      raw,
    };
  }

  async fetchStatus(input: { merchantTransactionId: string }): Promise<GatewayStatusResult> {
    const token = await this.fetchAccessToken();
    const res = await fetch(
      `${getPhonePeV2BaseUrl(this.creds.environment)}/checkout/v2/order/${encodeURIComponent(input.merchantTransactionId)}/status`,
      { headers: { Authorization: `O-Bearer ${token}` } }
    );
    if (!res.ok) return { status: "PENDING" };
    const raw = (await res.json()) as { state?: string; amount?: number; paymentDetails?: Array<{ transactionId?: string }> };
    return {
      status: raw.state === "COMPLETED" ? "COMPLETED" : raw.state === "FAILED" ? "FAILED" : "PENDING",
      providerPaymentId: raw.paymentDetails?.[0]?.transactionId,
      amountInPaise: raw.amount,
      raw,
    };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.creds.clientId || !this.creds.clientSecret || !this.creds.clientVersion) {
      return { ok: false, message: "Client ID, Client Secret, and Client Version are required." };
    }
    try {
      await this.fetchAccessToken();
      return { ok: true, message: "PhonePe v2 OAuth token acquired successfully." };
    } catch {
      return { ok: false, message: "Failed to authenticate with PhonePe v2 OAuth endpoint." };
    }
  }
}
