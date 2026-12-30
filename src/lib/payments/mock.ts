import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  CreateGatewayOrderInput,
  CreateGatewayOrderResult,
  GatewayRefundInput,
  GatewayRefundResult,
  GatewayStatusResult,
  PaymentProvider,
  VerifiedWebhookEvent,
} from "@/lib/payments/types";

const MOCK_WEBHOOK_SECRET = "shopit-mock-payment-webhook-secret";

export function signMockPaymentWebhook(rawBody: string, secret = MOCK_WEBHOOK_SECRET): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export class MockPaymentProvider implements PaymentProvider {
  readonly providerKey = "MOCK" as const;

  private assertNotProd() {
    if (process.env.NODE_ENV === "production") {
      throw new Error("MockPaymentProvider is disabled in production.");
    }
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    this.assertNotProd();
    const mockUrl = new URL("/dev/phonepe-mock", input.redirectUrl);
    mockUrl.searchParams.set("purpose", "order");
    mockUrl.searchParams.set("merchantTransactionId", input.merchantTransactionId);
    mockUrl.searchParams.set("amount", String(input.amountInPaise));
    mockUrl.searchParams.set("redirectUrl", input.redirectUrl);
    mockUrl.searchParams.set("callbackUrl", input.callbackUrl);
    return { providerOrderId: `mock_${input.merchantTransactionId}`, redirectUrl: mockUrl.toString(), raw: { mock: true } };
  }

  async verifyWebhook(input: {
    rawBody: string;
    headers: Headers;
    webhookSecret?: string | null;
  }): Promise<VerifiedWebhookEvent | null> {
    this.assertNotProd();
    const secret = input.webhookSecret || MOCK_WEBHOOK_SECRET;
    const sig = input.headers.get("x-mock-signature");
    if (!sig) return null;

    const expected = signMockPaymentWebhook(input.rawBody, secret);
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(input.rawBody) as Record<string, unknown>;
    } catch {
      return null;
    }

    const merchantTransactionId = typeof parsed.merchantTransactionId === "string" ? parsed.merchantTransactionId : "";
    const status = parsed.status === "COMPLETED" || parsed.status === "FAILED" ? parsed.status : "PENDING";
    if (!merchantTransactionId) return null;

    return {
      eventId: typeof parsed.eventId === "string" ? parsed.eventId : `mock:${merchantTransactionId}:${status}`,
      eventType: typeof parsed.eventType === "string" ? parsed.eventType : `payment.${status.toLowerCase()}`,
      merchantTransactionId,
      providerOrderId: typeof parsed.providerOrderId === "string" ? parsed.providerOrderId : undefined,
      providerPaymentId: typeof parsed.providerPaymentId === "string" ? parsed.providerPaymentId : `MOCKPAY_${Date.now()}`,
      amountInPaise: typeof parsed.amountInPaise === "number" ? parsed.amountInPaise : undefined,
      currency: "INR",
      status,
      raw: parsed,
    };
  }

  async refund(input: GatewayRefundInput): Promise<GatewayRefundResult> {
    this.assertNotProd();
    return {
      providerRefundId: `mock_rfnd_${input.idempotencyKey}`,
      status: "PROCESSED",
      raw: { mock: true, amountInPaise: input.amountInPaise },
    };
  }

  /** The simulator only knows what the developer pressed, so it never says "paid" when asked. */
  async fetchStatus(): Promise<GatewayStatusResult> {
    this.assertNotProd();
    return { status: "PENDING" };
  }

  async fetchRefund(input: { idempotencyKey: string }): Promise<GatewayRefundResult> {
    this.assertNotProd();
    return { providerRefundId: `mock_rfnd_${input.idempotencyKey}`, status: "PROCESSED" };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    this.assertNotProd();
    return { ok: true, message: "Mock gateway is active for local testing." };
  }
}
