import { createHmac, timingSafeEqual } from "node:crypto";

export type BillingCycle = "MONTHLY" | "YEARLY";

export type BillingCheckoutSession = {
  provider: "MOCK" | "RAZORPAY";
  providerSubscriptionId: string;
  redirectUrl: string;
};

export interface BillingProvider {
  readonly name: "MOCK" | "RAZORPAY";
  createSubscription(input: {
    storeId: string;
    subscriptionId: string;
    planKey: string;
    razorpayPlanId?: string | null;
    amountInPaise: number;
    billingCycle: BillingCycle;
    customerEmail: string;
    redirectUrl: string;
    callbackUrl: string;
  }): Promise<BillingCheckoutSession>;
  cancelSubscription(providerSubscriptionId: string, cancelAtCycleEnd: boolean): Promise<void>;
  verifyWebhookSignature(rawBody: string, signature: string | null): boolean;
}

export function getRazorpayWebhookSecret(): string {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("RAZORPAY_WEBHOOK_SECRET must be set in production.");
  }
  return "shopit_dev_razorpay_webhook_secret";
}

export function computeRazorpaySignature(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function verifyRazorpaySignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = computeRazorpaySignature(rawBody, secret);
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(signature.trim(), "utf8");
  return expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);
}

class MockBillingProvider implements BillingProvider {
  readonly name = "MOCK" as const;

  async createSubscription(input: {
    storeId: string;
    subscriptionId: string;
    planKey: string;
    amountInPaise: number;
    billingCycle: BillingCycle;
    redirectUrl: string;
    callbackUrl: string;
  }): Promise<BillingCheckoutSession> {
    if (process.env.NODE_ENV === "production") {
      throw new Error("MockBillingProvider cannot run in production. Configure Razorpay credentials.");
    }
    const providerSubscriptionId = `rzp_sub_mock_${input.subscriptionId}`;
    const qs = new URLSearchParams({
      subscriptionId: input.subscriptionId,
      providerSubscriptionId,
      planKey: input.planKey,
      billingCycle: input.billingCycle,
      amount: String(input.amountInPaise),
      redirectUrl: input.redirectUrl,
      callbackUrl: input.callbackUrl,
    });
    return {
      provider: "MOCK",
      providerSubscriptionId,
      redirectUrl: `/dev/razorpay-mock?${qs.toString()}`,
    };
  }

  async cancelSubscription(): Promise<void> {
    // No remote API call in mock mode
  }

  verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
    return verifyRazorpaySignature(rawBody, signature, getRazorpayWebhookSecret());
  }
}

class RazorpayBillingProvider implements BillingProvider {
  readonly name = "RAZORPAY" as const;
  private readonly keyId: string;
  private readonly keySecret: string;

  constructor(keyId: string, keySecret: string) {
    this.keyId = keyId;
    this.keySecret = keySecret;
  }

  async createSubscription(input: {
    storeId: string;
    subscriptionId: string;
    planKey: string;
    razorpayPlanId?: string | null;
    billingCycle: BillingCycle;
    customerEmail: string;
    redirectUrl: string;
  }): Promise<BillingCheckoutSession> {
    if (!input.razorpayPlanId) {
      throw new Error(`Razorpay plan ID is not configured for ${input.planKey} (${input.billingCycle}).`);
    }
    const authHeader = Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64");
    const res = await fetch("https://api.razorpay.com/v1/subscriptions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${authHeader}`,
      },
      body: JSON.stringify({
        plan_id: input.razorpayPlanId,
        total_count: input.billingCycle === "YEARLY" ? 10 : 120,
        customer_notify: 1,
        notes: {
          storeId: input.storeId,
          subscriptionId: input.subscriptionId,
          planKey: input.planKey,
          billingCycle: input.billingCycle,
          customerEmail: input.customerEmail,
        },
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Razorpay subscription creation failed (${res.status}): ${text}`);
    }
    const data = (await res.json()) as { id: string; short_url?: string };
    return {
      provider: "RAZORPAY",
      providerSubscriptionId: data.id,
      redirectUrl: data.short_url ?? input.redirectUrl,
    };
  }

  async cancelSubscription(providerSubscriptionId: string, cancelAtCycleEnd: boolean): Promise<void> {
    const authHeader = Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64");
    const res = await fetch(`https://api.razorpay.com/v1/subscriptions/${providerSubscriptionId}/cancel`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${authHeader}`,
      },
      body: JSON.stringify({ cancel_at_cycle_end: cancelAtCycleEnd ? 1 : 0 }),
    });
    if (!res.ok) {
      throw new Error(`Razorpay cancel failed (${res.status})`);
    }
  }

  verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
    return verifyRazorpaySignature(rawBody, signature, getRazorpayWebhookSecret());
  }
}

export function getBillingProvider(): BillingProvider {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (keyId && keySecret) {
    return new RazorpayBillingProvider(keyId, keySecret);
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set in production.");
  }
  return new MockBillingProvider();
}
