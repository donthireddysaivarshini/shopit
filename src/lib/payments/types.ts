export type PaymentProviderKey = "RAZORPAY" | "PHONEPE" | "CASHFREE" | "COD" | "MOCK";

export type CodSettings = {
  feeInPaise?: number;
  minOrderInPaise?: number;
  maxOrderInPaise?: number;
  requireOtp?: boolean;
};

export type RazorpayCredentials = {
  keyId: string;
  keySecret: string;
  webhookSecret?: string;
};

export type PhonePeV2Credentials = {
  clientId: string;
  clientSecret: string;
  clientVersion: string;
  webhookUsername?: string;
  webhookPassword?: string;
  environment?: "SANDBOX" | "PRODUCTION";
};

export type CashfreeCredentials = {
  appId: string;
  secretKey: string;
  webhookSecret?: string;
  environment?: "SANDBOX" | "PRODUCTION";
};

export type CreateGatewayOrderInput = {
  storeId: string;
  orderId: string;
  merchantTransactionId: string;
  amountInPaise: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  redirectUrl: string;
  callbackUrl: string;
  /** Time left to pay, where the provider can end the payment by itself. */
  expiresInSeconds?: number;
};

export type CreateGatewayOrderResult = {
  providerOrderId: string;
  redirectUrl: string;
  raw?: unknown;
};

export type VerifiedWebhookEvent = {
  eventId: string;
  eventType: string;
  merchantTransactionId: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  amountInPaise?: number;
  currency?: string;
  method?: string;
  status: "COMPLETED" | "FAILED" | "PENDING";
  /** Set when the event is about a refund and not about a payment. */
  refund?: { providerRefundId: string; idempotencyKey?: string; status: "PROCESSED" | "PENDING" | "FAILED" };
  raw: unknown;
};

export type GatewayRefundInput = {
  /** The provider's id of the payment (Razorpay asks for this one). */
  providerPaymentId: string | null;
  /** Our id of the payment attempt (PhonePe asks for this one). */
  merchantTransactionId: string;
  amountInPaise: number;
  /** The same key is used again after a timeout, so money is never sent back twice. */
  idempotencyKey: string;
  reason?: string;
};

export type GatewayRefundResult = {
  providerRefundId: string;
  status: "PROCESSED" | "PENDING" | "FAILED";
  raw?: unknown;
};

/** What the provider says about one attempt. A failed call throws: "could not check" is not an answer (PO-PAY-01). */
export type GatewayStatusResult = {
  status: "COMPLETED" | "FAILED" | "PENDING";
  providerPaymentId?: string;
  amountInPaise?: number;
  currency?: string;
  /** upi, card, netbanking, wallet */
  method?: string;
  failureCode?: string;
  failureMessage?: string;
  raw?: unknown;
};

export interface PaymentProvider {
  readonly providerKey: PaymentProviderKey;
  createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult>;
  verifyWebhook(input: {
    rawBody: string;
    headers: Headers;
    webhookSecret?: string | null;
  }): Promise<VerifiedWebhookEvent | null>;
  refund(input: GatewayRefundInput): Promise<GatewayRefundResult>;
  fetchStatus(input: {
    merchantTransactionId: string;
    providerOrderId?: string | null;
  }): Promise<GatewayStatusResult>;
  fetchRefund(input: { providerRefundId: string | null; idempotencyKey: string }): Promise<GatewayRefundResult>;
  /** `unreachable`: no answer, which says nothing about the keys. */
  testConnection(): Promise<{ ok: boolean; message: string; unreachable?: boolean }>;
}
