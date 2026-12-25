import { createHmac, timingSafeEqual } from "node:crypto";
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

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    const res = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: this.authHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: input.amountInPaise,
        currency: "INR",
        receipt: input.merchantTransactionId,
        notes: { storeId: input.storeId, orderId: input.orderId },
      }),
    });
    if (!res.ok) {
      throw new Error(`Razorpay createOrder failed with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as { id?: string };
    if (!raw.id) throw new Error("Razorpay response missing order id.");

    const checkoutUrl = new URL(input.redirectUrl);
    checkoutUrl.searchParams.set("gateway", "razorpay");
    checkoutUrl.searchParams.set("razorpayOrderId", raw.id);
    return { providerOrderId: raw.id, redirectUrl: checkoutUrl.toString(), raw };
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
    const payload = parsed.payload as {
      payment?: { entity?: { id?: string; order_id?: string; amount?: number; notes?: Record<string, string> } };
      order?: { entity?: { id?: string; receipt?: string; amount?: number } };
    } | undefined;
    const payEntity = payload?.payment?.entity;
    const ordEntity = payload?.order?.entity;
    const eventId =
      input.headers.get("x-razorpay-event-id") ||
      `${eventType}:${payEntity?.id ?? ordEntity?.id ?? "unknown"}`;

    const status: VerifiedWebhookEvent["status"] =
      eventType === "payment.captured" || eventType === "order.paid"
        ? "COMPLETED"
        : eventType === "payment.failed"
          ? "FAILED"
          : "PENDING";

    const merchantTransactionId =
      ordEntity?.receipt ||
      (payEntity?.notes?.orderId ? `ord_${payEntity.notes.orderId}` : "") ||
      payEntity?.order_id ||
      "";
    if (!merchantTransactionId) return null;

    return {
      eventId,
      eventType,
      merchantTransactionId,
      providerOrderId: payEntity?.order_id ?? ordEntity?.id,
      providerPaymentId: payEntity?.id,
      amountInPaise: typeof payEntity?.amount === "number" ? payEntity.amount : ordEntity?.amount,
      status,
      raw: parsed,
    };
  }

  async refund(input: GatewayRefundInput): Promise<GatewayRefundResult> {
    const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(input.providerPaymentId)}/refund`, {
      method: "POST",
      headers: {
        Authorization: this.authHeader(),
        "Content-Type": "application/json",
        "X-Razorpay-Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        amount: input.amountInPaise,
        notes: input.reason ? { reason: input.reason } : undefined,
      }),
    });
    if (!res.ok) {
      throw new Error(`Razorpay refund failed with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as { id?: string; status?: string };
    return {
      providerRefundId: raw.id ?? input.idempotencyKey,
      status: raw.status === "processed" ? "PROCESSED" : "PENDING",
      raw,
    };
  }

  async fetchStatus(input: {
    merchantTransactionId: string;
    providerOrderId?: string | null;
  }): Promise<GatewayStatusResult> {
    if (!input.providerOrderId) return { status: "PENDING" };
    const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(input.providerOrderId)}`, {
      headers: { Authorization: this.authHeader() },
    });
    if (!res.ok) return { status: "PENDING" };
    const raw = (await res.json()) as { status?: string; amount?: number };
    return {
      status: raw.status === "paid" ? "COMPLETED" : "PENDING",
      amountInPaise: raw.amount,
      raw,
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
