import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  CashfreeCredentials,
  CreateGatewayOrderInput,
  CreateGatewayOrderResult,
  GatewayRefundInput,
  GatewayRefundResult,
  GatewayStatusResult,
  PaymentProvider,
  VerifiedWebhookEvent,
} from "@/lib/payments/types";

function getCashfreeBaseUrl(env?: "SANDBOX" | "PRODUCTION"): string {
  return env === "PRODUCTION" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg";
}

export function verifyCashfreeWebhookSignature(
  timestamp: string | null,
  rawBody: string,
  receivedSignature: string | null,
  secret: string
): boolean {
  if (!timestamp || !receivedSignature || !secret) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}${rawBody}`).digest("base64");
  const a = Buffer.from(receivedSignature, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export class CashfreePaymentProvider implements PaymentProvider {
  readonly providerKey = "CASHFREE" as const;

  constructor(private readonly creds: CashfreeCredentials) {}

  private headers(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      "x-api-version": "2023-08-01",
      "x-client-id": this.creds.appId,
      "x-client-secret": this.creds.secretKey,
    };
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    const res = await fetch(`${getCashfreeBaseUrl(this.creds.environment)}/orders`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        order_id: input.merchantTransactionId,
        order_amount: Number((input.amountInPaise / 100).toFixed(2)),
        order_currency: "INR",
        customer_details: {
          customer_id: input.storeId,
          customer_name: input.customerName,
          customer_email: input.customerEmail,
          customer_phone: input.customerPhone.replace(/^\+91/, ""),
        },
        order_meta: {
          return_url: input.redirectUrl,
          notify_url: input.callbackUrl,
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`Cashfree createOrder failed with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as { cf_order_id?: string | number; payment_session_id?: string };
    const checkoutUrl = new URL(input.redirectUrl);
    checkoutUrl.searchParams.set("gateway", "cashfree");
    if (raw.payment_session_id) checkoutUrl.searchParams.set("sessionId", raw.payment_session_id);
    return {
      providerOrderId: String(raw.cf_order_id ?? input.merchantTransactionId),
      redirectUrl: checkoutUrl.toString(),
      raw,
    };
  }

  async verifyWebhook(input: {
    rawBody: string;
    headers: Headers;
    webhookSecret?: string | null;
  }): Promise<VerifiedWebhookEvent | null> {
    const secret = input.webhookSecret || this.creds.webhookSecret || this.creds.secretKey;
    const timestamp = input.headers.get("x-webhook-timestamp");
    const sig = input.headers.get("x-webhook-signature");
    if (!verifyCashfreeWebhookSignature(timestamp, input.rawBody, sig, secret)) return null;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(input.rawBody) as Record<string, unknown>;
    } catch {
      return null;
    }

    const eventType = typeof parsed.type === "string" ? parsed.type : "";
    const data = (parsed.data ?? {}) as {
      order?: { order_id?: string; order_amount?: number };
      payment?: { cf_payment_id?: string | number; payment_status?: string; payment_amount?: number };
    };
    const merchantTransactionId = data.order?.order_id ?? "";
    if (!merchantTransactionId) return null;

    const status: VerifiedWebhookEvent["status"] =
      data.payment?.payment_status === "SUCCESS" || eventType === "PAYMENT_SUCCESS_WEBHOOK"
        ? "COMPLETED"
        : data.payment?.payment_status === "FAILED" || eventType === "PAYMENT_FAILED_WEBHOOK"
          ? "FAILED"
          : "PENDING";

    const rupees = data.payment?.payment_amount ?? data.order?.order_amount;
    return {
      eventId: `${eventType}:${merchantTransactionId}:${data.payment?.cf_payment_id ?? "none"}`,
      eventType,
      merchantTransactionId,
      providerOrderId: merchantTransactionId,
      providerPaymentId: data.payment?.cf_payment_id ? String(data.payment.cf_payment_id) : undefined,
      amountInPaise: typeof rupees === "number" ? Math.round(rupees * 100) : undefined,
      status,
      raw: parsed,
    };
  }

  async refund(input: GatewayRefundInput): Promise<GatewayRefundResult> {
    const res = await fetch(
      `${getCashfreeBaseUrl(this.creds.environment)}/orders/${encodeURIComponent(input.merchantTransactionId)}/refunds`,
      {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({
          refund_id: input.idempotencyKey,
          refund_amount: Number((input.amountInPaise / 100).toFixed(2)),
          refund_note: input.reason ?? "Merchant refund",
        }),
      }
    );
    if (!res.ok) {
      throw new Error(`Cashfree refund failed with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as { cf_refund_id?: string | number; refund_status?: string };
    return {
      providerRefundId: String(raw.cf_refund_id ?? input.idempotencyKey),
      status: raw.refund_status === "SUCCESS" ? "PROCESSED" : "PENDING",
      raw,
    };
  }

  async fetchStatus(input: { merchantTransactionId: string }): Promise<GatewayStatusResult> {
    const res = await fetch(
      `${getCashfreeBaseUrl(this.creds.environment)}/orders/${encodeURIComponent(input.merchantTransactionId)}`,
      { headers: this.headers() }
    );
    if (!res.ok) return { status: "PENDING" };
    const raw = (await res.json()) as { order_status?: string; order_amount?: number };
    return {
      status: raw.order_status === "PAID" ? "COMPLETED" : raw.order_status === "EXPIRED" ? "FAILED" : "PENDING",
      amountInPaise: typeof raw.order_amount === "number" ? Math.round(raw.order_amount * 100) : undefined,
      raw,
    };
  }

  async fetchRefund(): Promise<GatewayRefundResult> {
    throw new Error("Cashfree is not offered yet.");
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.creds.appId || !this.creds.secretKey) {
      return { ok: false, message: "App ID and Secret Key are required." };
    }
    try {
      const res = await fetch(`${getCashfreeBaseUrl(this.creds.environment)}/orders?limit=1`, {
        headers: this.headers(),
      });
      if (res.ok || res.status === 404) {
        return { ok: true, message: "Connected to Cashfree PG v3 successfully." };
      }
      return { ok: false, message: `Cashfree returned HTTP ${res.status}. Verify your App ID and Secret Key.` };
    } catch {
      return { ok: false, message: "Unable to reach Cashfree API from this server." };
    }
  }
}
