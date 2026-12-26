export type ExpectedPaymentSnapshot = {
  provider: string;
  amountInPaise: number;
  currency: string;
};

export type ReceivedPaymentSnapshot = {
  provider: string;
  amountInPaise: number;
  currency: string;
  status: string;
};

export type PaymentVerificationResult =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * Server-side payment verification guard (AC-PAY-01, Rule 8).
 * An order may ONLY transition to paid when provider, amountInPaise, currency,
 * and confirmed status match exactly — and MOCK is never accepted in production.
 */
export function verifyPaymentMatch(input: {
  expected: ExpectedPaymentSnapshot;
  received: ReceivedPaymentSnapshot;
  nodeEnv?: string;
}): PaymentVerificationResult {
  const env = input.nodeEnv ?? process.env.NODE_ENV;
  const expectedProvider = input.expected.provider.trim().toUpperCase();
  const receivedProvider = input.received.provider.trim().toUpperCase();

  if (env === "production" && receivedProvider === "MOCK") {
    return { ok: false, reason: "Mock payments cannot confirm orders in production." };
  }

  if (expectedProvider !== receivedProvider) {
    return { ok: false, reason: `Provider mismatch: expected ${expectedProvider}, got ${receivedProvider}.` };
  }

  if (input.expected.currency.toUpperCase() !== input.received.currency.toUpperCase()) {
    return { ok: false, reason: `Currency mismatch: expected ${input.expected.currency}, got ${input.received.currency}.` };
  }

  if (Math.round(input.expected.amountInPaise) !== Math.round(input.received.amountInPaise)) {
    return {
      ok: false,
      reason: `Amount mismatch: expected ${input.expected.amountInPaise} paise, got ${input.received.amountInPaise} paise.`,
    };
  }

  const okStatuses = new Set(["CAPTURED", "PAID", "COMPLETED", "SUCCESS"]);
  if (!okStatuses.has(input.received.status.trim().toUpperCase())) {
    return { ok: false, reason: `Payment status "${input.received.status}" is not confirmed.` };
  }

  return { ok: true };
}

export type RefundLifecycleStatus = "REQUESTED" | "PROCESSING" | "SUCCEEDED" | "FAILED";

const REFUND_TRANSITIONS: Record<RefundLifecycleStatus, ReadonlySet<RefundLifecycleStatus>> = {
  REQUESTED: new Set(["PROCESSING", "FAILED"]),
  PROCESSING: new Set(["SUCCEEDED", "FAILED"]),
  SUCCEEDED: new Set([]),
  FAILED: new Set(["PROCESSING"]),
};

/**
 * Enforces AC-PAY-03: a refund can only reach SUCCEEDED from PROCESSING after
 * server-side provider confirmation — never directly from REQUESTED.
 */
export function canTransitionRefundStatus(
  from: RefundLifecycleStatus,
  to: RefundLifecycleStatus
): boolean {
  return REFUND_TRANSITIONS[from].has(to);
}
