import { createHmac, timingSafeEqual } from "node:crypto";
import { GatewayRejectedError, gatewayFetch } from "@/lib/payments/http";
import type {
  CreateGatewayOrderInput,
  CreateGatewayOrderResult,
  GatewayRefundInput,
  GatewayRefundResult,
  GatewayStatusResult,
  PaymentProvider,
  RazorpayCredentials,
  VerifiedWebhookEvent,
} from "@/lib/payments/types";

export function verifyRazorpayRawBodySignature(
  rawBody: string,
  receivedSignature: string | null,
  secret: string
): boolean {
  if (!receivedSignature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(receivedSignature, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export class RazorpayPaymentProvider implements PaymentProvider {
  readonly providerKey = "RAZORPAY" as const;

  constructor(private readonly creds: RazorpayCredentials) {}

  private authHeader(): string {
    return `Basic ${Buffer.from(`${this.creds.keyId}:${this.creds.keySecret}`).toString("base64")}`;
  }

  private call<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
    return gatewayFetch<T>("Razorpay", `https://api.razorpay.com/v1${path}`, {
      method: init.method ?? "GET",
      headers: { Authorization: this.authHeader(), ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    });
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    const raw = await this.call<{ id?: string }>("/orders", {
      method: "POST", body: { amount: input.amountInPaise, currency: "INR", receipt: input.merchantTransactionId, notes: { storeId: input.storeId, orderId: input.orderId } },
    });
    if (!raw.id) throw new Error("Razorpay response missing order id.");
    // The shopper pays in a window on our own page, which is opened with this id.
    return { providerOrderId: raw.id, redirectUrl: input.redirectUrl, raw };
  }

  /** Proof that the browser really comes from Razorpay. Only a reason to ask for the status, never "paid" by itself. */
  verifyBrowserReturn(input: { ourProviderOrderId: string; paymentId: string; signature: string }): boolean {
    return verifyRazorpayRawBodySignature(`${input.ourProviderOrderId}|${input.paymentId}`, input.signature, this.creds.keySecret);
  }

  async verifyWebhook(input: {
    rawBody: string;
    headers: Headers;
    webhookSecret?: string | null;
  }): Promise<VerifiedWebhookEvent | null> {
    const secret = input.webhookSecret || this.creds.webhookSecret || "";
    const sig = input.headers.get("x-razorpay-signature");
    if (!verifyRazorpayRawBodySignature(input.rawBody, sig, secret)) return null;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(input.rawBody) as Record<string, unknown>;
    } catch {
      return null;
    }

    const eventType = typeof parsed.event === "string" ? parsed.event : "";
    type Pay = { id?: string; order_id?: string; amount?: number; currency?: string; status?: string; method?: string };
    const payload = parsed.payload as { payment?: { entity?: Pay }; refund?: { entity?: { id?: string; status?: string } }; order?: { entity?: { id?: string; receipt?: string } } } | undefined;
    const pay = payload?.payment?.entity;
    const refund = payload?.refund?.entity;
    const providerOrderId = pay?.order_id ?? payload?.order?.entity?.id;
    const isRefund = eventType.startsWith("refund.") && refund?.id;
    return {
      eventId: input.headers.get("x-razorpay-event-id") || `${eventType}:${refund?.id ?? pay?.id ?? providerOrderId ?? "unknown"}`,
      eventType, merchantTransactionId: payload?.order?.entity?.receipt ?? "", providerOrderId, providerPaymentId: pay?.id, amountInPaise: pay?.amount, currency: pay?.currency, method: pay?.method,
      // The state of the payment decides, not the name of the event.
      status: pay?.status === "captured" ? "COMPLETED" : pay?.status === "failed" ? "FAILED" : "PENDING",
      ...(isRefund ? { refund: { providerRefundId: refund.id!, status: refund.status === "processed" ? "PROCESSED" as const : refund.status === "failed" ? "FAILED" as const : "PENDING" as const } } : {}),
      raw: parsed,
    };
  }

  private toRefund(raw: { id?: string; status?: string }, key: string): GatewayRefundResult {
    return { providerRefundId: raw.id ?? key, status: raw.status === "processed" ? "PROCESSED" : raw.status === "failed" ? "FAILED" : "PENDING", raw };
  }

  async refund(input: GatewayRefundInput): Promise<GatewayRefundResult> {
    if (!input.providerPaymentId) throw new GatewayRejectedError("Razorpay: this payment has no payment id.");
    const raw = await this.call<{ id?: string; status?: string }>(`/payments/${encodeURIComponent(input.providerPaymentId)}/refund`, {
      method: "POST", headers: { "X-Refund-Idempotency": input.idempotencyKey }, body: { amount: input.amountInPaise, ...(input.reason ? { notes: { reason: input.reason } } : {}) },
    });
    return this.toRefund(raw, input.idempotencyKey);
  }

  async fetchRefund(input: { providerRefundId: string | null; idempotencyKey: string }): Promise<GatewayRefundResult> {
    if (!input.providerRefundId) throw new Error("Razorpay: the refund has no id yet.");
    return this.toRefund(await this.call(`/refunds/${encodeURIComponent(input.providerRefundId)}`), input.idempotencyKey);
  }

  /** Looks at the payments, not at the order: they carry the payment id, the method and the reason of a failure. */
  async fetchStatus(input: { merchantTransactionId: string; providerOrderId?: string | null }): Promise<GatewayStatusResult> {
    if (!input.providerOrderId) return { status: "PENDING" };
    type Item = { id: string; status: string; amount: number; currency: string; method?: string; error_code?: string | null; error_description?: string | null };
    const { items = [] } = await this.call<{ items?: Item[] }>(`/orders/${encodeURIComponent(input.providerOrderId)}/payments`);
    const captured = items.find((p) => p.status === "captured" || p.status === "refunded");
    const known = captured ?? items.find((p) => p.status !== "failed") ?? items[0];
    if (!known) return { status: "PENDING" };
    return {
      // One order can hold several tries: it failed only when no try is open or paid. "authorized" waits for the capture.
      status: captured ? "COMPLETED" : known.status === "failed" ? "FAILED" : "PENDING",
      providerPaymentId: known.id, amountInPaise: known.amount, currency: known.currency, method: known.method,
      ...(known.status === "failed" ? { failureCode: known.error_code ?? undefined, failureMessage: known.error_description ?? undefined } : {}),
    };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.creds.keyId || !this.creds.keySecret) {
      return { ok: false, message: "Key ID and Key Secret are required." };
    }
    try {
      const res = await fetch("https://api.razorpay.com/v1/orders?count=1", {
        headers: { Authorization: this.authHeader() },
      });
      if (res.ok) return { ok: true, message: "Connected to Razorpay API successfully." };
      return { ok: false, message: `Razorpay returned HTTP ${res.status}. Verify your Key ID and Secret.` };
    } catch {
      return { ok: false, message: "Unable to reach Razorpay API from this server." };
    }
  }
}
