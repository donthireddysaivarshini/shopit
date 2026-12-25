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
  status: "COMPLETED" | "FAILED" | "PENDING";
  raw: unknown;
};

export type GatewayRefundInput = {
  providerPaymentId: string;
  amountInPaise: number;
  idempotencyKey: string;
  reason?: string;
};

export type GatewayRefundResult = {
  providerRefundId: string;
  status: "PROCESSED" | "PENDING" | "FAILED";
  raw?: unknown;
};

export type GatewayStatusResult = {
  status: "COMPLETED" | "FAILED" | "PENDING";
  providerPaymentId?: string;
  amountInPaise?: number;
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
  testConnection(): Promise<{ ok: boolean; message: string }>;
}
