import { afterEach, describe, expect, it, vi } from "vitest";
import { addCycle, couponProblem, planAmounts, splitGst, taxNote } from "@/lib/billing/pricing";
import { billingProviderNamed, computeRazorpaySignature, getBillingProvider, RazorpayBillingProvider, verifyRazorpaySignature } from "@/lib/billing/provider";
import { startOfNewPlan } from "@/lib/billing/subscriptions";
import { readBillingEvent } from "@/lib/billing/webhook";

const GSTIN = "29AAACS1234A1Z5";
const plan = { priceInPaise: 99900, yearlyPriceInPaise: 959000 };

describe("Plans and prices of Shopit", () => {
  it("charges GST only with a GST number, on the price after the discount", () => {
    vi.stubEnv("SHOPIT_GSTIN", "");
    expect(planAmounts(plan, "MONTHLY")).toMatchObject({ gstInPaise: 0, totalInPaise: 99900 });
    expect(taxNote()).toBe("No GST is added");
    vi.stubEnv("SHOPIT_GSTIN", GSTIN);
    expect(taxNote()).toBe("+ 18% GST");
    expect(planAmounts(plan, "MONTHLY", 20)).toEqual({ baseInPaise: 99900, discountInPaise: 19980, subtotalInPaise: 79920, gstInPaise: 14386, totalInPaise: 94306 });
    expect(planAmounts(plan, "YEARLY").totalInPaise).toBe(1131620);
    expect(splitGst(14385, "29")).toEqual({ cgstInPaise: 7192, sgstInPaise: 7193, igstInPaise: 0 });
    expect(splitGst(14385, "27")).toEqual({ cgstInPaise: 0, sgstInPaise: 0, igstInPaise: 14385 });
    expect(splitGst(14385, null)).toMatchObject({ igstInPaise: 14385 });
  });

  it("refuses codes that are off, over or used up", () => {
    const coupon = { id: "c", code: "X", discountPercent: 20, maxRedemptions: 2, redeemedCount: 1, isActive: true, expiresAt: null, createdAt: new Date() };
    expect(couponProblem(coupon, "X")).toBeNull();
    expect(couponProblem({ ...coupon, redeemedCount: 2 }, "X")).toMatch(/used up/);
    expect(couponProblem({ ...coupon, isActive: false }, "X")).toMatch(/not valid/);
    expect(couponProblem({ ...coupon, expiresAt: new Date(0) }, "X")).toMatch(/not valid/);
    expect(couponProblem(null, "X")).toMatch(/not valid/);
  });

  it("a month is a calendar month, and a new plan starts when the paid time is over", () => {
    expect(addCycle(new Date("2027-01-31T10:00:00Z"), "MONTHLY").toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(addCycle(new Date("2028-02-29T10:00:00Z"), "YEARLY").toISOString()).toBe("2029-02-28T10:00:00.000Z");
    const now = new Date("2027-01-01T00:00:00Z");
    const later = new Date("2027-01-10T00:00:00Z");
    const sub = { trialEndsAt: later, currentPeriodEnd: later };
    expect(startOfNewPlan({ ...sub, status: "TRIALING" }, now)).toEqual(later);
    expect(startOfNewPlan({ ...sub, status: "ACTIVE" }, now)).toEqual(later);
    expect(startOfNewPlan({ ...sub, status: "PAST_DUE" }, now)).toBeNull();
    expect(startOfNewPlan({ ...sub, status: "EXPIRED" }, now)).toBeNull();
    expect(startOfNewPlan({ ...sub, status: "TRIALING" }, new Date("2027-01-09T23:30:00Z"))).toBeNull();
  });

  it("reads only what is needed from a message, and only a captured payment counts", () => {
    const body = (status: string) => ({ event: "subscription.charged", created_at: 1_800_000_000, payload: { subscription: { entity: { id: "sub_1", current_start: 1_800_000_000, current_end: 1_802_592_000 } }, payment: { entity: { id: "pay_1", amount: 5, currency: "INR", status, email: "a@b.c", card: { last4: "1111" } } } } });
    const event = readBillingEvent(body("captured"))!;
    expect(JSON.stringify(event)).not.toMatch(/a@b|1111/);
    expect(event).toMatchObject({ providerSubscriptionId: "sub_1", charge: { paymentId: "pay_1", amountInPaise: 5 } });
    expect(readBillingEvent(body("authorized"))).toMatchObject({ charge: null });
    expect(readBillingEvent({ event: "payment.captured", payload: {} })).toEqual({ type: "payment.captured", providerSubscriptionId: null });
    expect(readBillingEvent({ hello: 1 })).toBeNull();
    expect(verifyRazorpaySignature("x", computeRazorpaySignature("x", "s"), "s")).toBe(true);
    expect(verifyRazorpaySignature("y", computeRazorpaySignature("x", "s"), "s")).toBe(false);
  });

  it("the simulator is impossible in production", () => {
    for (const name of ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"]) vi.stubEnv(name, "");
    expect(getBillingProvider().name).toBe("MOCK");
    vi.stubEnv("NODE_ENV", "production");
    expect(() => getBillingProvider()).toThrow(/must be set/);
    expect(billingProviderNamed("MOCK")).toBeNull();
  });
});

describe("Razorpay", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("asks for exactly the amount and the start day, and reads paid invoices oldest first", async () => {
    const calls: { url: string; body: Record<string, unknown> | null }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
      const answer = url.endsWith("/plans") ? { id: "plan_1" } : url.includes("/invoices") ? { items: [{ status: "paid", payment_id: "pay_2", amount: 10, currency: "INR", billing_start: 200, billing_end: 300 }, { status: "issued", payment_id: null, amount: 10, currency: "INR" }, { status: "paid", payment_id: "pay_1", amount: 10, currency: "INR", billing_start: 100, billing_end: 200 }] } : { id: "sub_1", short_url: "https://rzp.io/x", status: "active" };
      return new Response(JSON.stringify(answer), { status: 200 });
    });
    const provider = new RazorpayBillingProvider("key", "secret");
    expect(await provider.createSubscription({ attemptId: "a1", planName: "Growth", cycle: "YEARLY", amountInPaise: 1131620, startsAt: new Date(1_900_000_000_000) })).toEqual({ id: "sub_1", url: "https://rzp.io/x" });
    expect(calls[0].body).toEqual({ period: "yearly", interval: 1, item: { name: "Shopit Growth", amount: 1131620, currency: "INR" } });
    expect(calls[1].body).toMatchObject({ plan_id: "plan_1", total_count: 10, start_at: 1_900_000_000, notes: { attemptId: "a1" } });
    const state = await provider.fetchSubscription("sub_1");
    expect(state.charges.map((c) => c.paymentId)).toEqual(["pay_1", "pay_2"]);
    await provider.cancelSubscription("sub_1", true);
    expect(calls.at(-1)).toMatchObject({ url: "https://api.razorpay.com/v1/subscriptions/sub_1/cancel", body: { cancel_at_cycle_end: 1 } });
  });
});
