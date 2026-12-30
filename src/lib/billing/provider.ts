import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { BillingCycle } from "@/lib/billing/pricing";
import { gatewayFetch } from "@/lib/payments/http";

/**
 * Shopit's own Razorpay account, for the plans of merchants (ADR-029). It has nothing to do with the
 * accounts merchants connect for their shoppers.
 */
export type ProviderCharge = { paymentId: string; amountInPaise: number; currency: string; periodStart: Date | null; periodEnd: Date | null };
export type ProviderState = { status: string; charges: ProviderCharge[] };

export interface BillingProvider {
  readonly name: "MOCK" | "RAZORPAY";
  /** `startsAt`: the first payment is taken then; until that day only the permission is given. */
  createSubscription(input: { attemptId: string; planName: string; cycle: BillingCycle; amountInPaise: number; startsAt: Date | null }): Promise<{ id: string; url: string }>;
  cancelSubscription(id: string, atCycleEnd: boolean): Promise<void>;
  /** Null when the provider keeps no record to ask for (the simulator). */
  fetchSubscription(id: string): Promise<ProviderState | null>;
}

export function getRazorpayWebhookSecret(): string {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") throw new Error("RAZORPAY_WEBHOOK_SECRET must be set in production.");
  return "shopit_dev_razorpay_webhook_secret";
}

export const computeRazorpaySignature = (rawBody: string, secret: string): string => createHmac("sha256", secret).update(rawBody).digest("hex");

export function verifyRazorpaySignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = Buffer.from(computeRazorpaySignature(rawBody, secret), "utf8");
  const actual = Buffer.from(signature.trim(), "utf8");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Local development and tests. The page it leads to sends signed messages like Razorpay. */
class MockBillingProvider implements BillingProvider {
  readonly name = "MOCK" as const;
  async createSubscription() {
    const id = `sub_mock_${randomBytes(8).toString("hex")}`;
    return { id, url: `/dev/razorpay-mock?id=${id}` };
  }
  async cancelSubscription() {}
  async fetchSubscription() {
    return null;
  }
}

const API = "https://api.razorpay.com/v1";
/** Razorpay wants a number of payments; after ten years the merchant confirms again. */
const PAYMENTS = { MONTHLY: 120, YEARLY: 10 } as const;
const date = (seconds: unknown) => (typeof seconds === "number" && seconds > 0 ? new Date(seconds * 1000) : null);

export class RazorpayBillingProvider implements BillingProvider {
  readonly name = "RAZORPAY" as const;
  private readonly headers: Record<string, string>;
  constructor(keyId: string, keySecret: string) {
    this.headers = { "Content-Type": "application/json", Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}` };
  }
  private call<T>(path: string, body?: object): Promise<T> {
    return gatewayFetch<T>("Razorpay", `${API}${path}`, body ? { method: "POST", headers: this.headers, body: JSON.stringify(body) } : { headers: this.headers });
  }

  async createSubscription({ attemptId, planName, cycle, amountInPaise, startsAt }: Parameters<BillingProvider["createSubscription"]>[0]) {
    // Prices, codes and GST can change, and a plan at Razorpay cannot. So each checkout gets a plan with exactly its amount.
    const plan = await this.call<{ id: string }>("/plans", { period: cycle === "YEARLY" ? "yearly" : "monthly", interval: 1, item: { name: `Shopit ${planName}`, amount: amountInPaise, currency: "INR" } });
    const subscription = await this.call<{ id: string; short_url: string }>("/subscriptions", {
      plan_id: plan.id, total_count: PAYMENTS[cycle], quantity: 1, customer_notify: 1, notes: { attemptId },
      ...(startsAt ? { start_at: Math.floor(startsAt.getTime() / 1000) } : {}),
    });
    return { id: subscription.id, url: subscription.short_url };
  }

  async cancelSubscription(id: string, atCycleEnd: boolean) {
    await this.call(`/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });
  }

  async fetchSubscription(id: string): Promise<ProviderState> {
    type Invoice = { status: string; payment_id: string | null; amount_paid?: number; amount: number; currency: string; billing_start?: number; billing_end?: number };
    const [subscription, invoices] = await Promise.all([
      this.call<{ status: string }>(`/subscriptions/${encodeURIComponent(id)}`),
      this.call<{ items: Invoice[] }>(`/invoices?subscription_id=${encodeURIComponent(id)}`),
    ]);
    return {
      status: subscription.status,
      charges: invoices.items
        .filter((i) => i.status === "paid" && i.payment_id)
        .map((i) => ({ paymentId: i.payment_id!, amountInPaise: i.amount_paid ?? i.amount, currency: i.currency, periodStart: date(i.billing_start), periodEnd: date(i.billing_end) }))
        .reverse(),
    };
  }
}

export function getBillingProvider(): BillingProvider {
  const { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: keySecret } = process.env;
  if (keyId && keySecret) return new RazorpayBillingProvider(keyId, keySecret);
  if (process.env.NODE_ENV === "production") throw new Error("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set in production.");
  return new MockBillingProvider();
}
/** A subscription is always handled by the provider that made it. */
export function billingProviderNamed(name: string | null): BillingProvider | null {
  try {
    const provider = getBillingProvider();
    return provider.name === name ? provider : null;
  } catch {
    return null;
  }
}
