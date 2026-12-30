import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import type { BillingProvider, ProviderState } from "@/lib/billing/provider";

/** AC-BIL-01 to 04 and QA-75: recorded messages of Razorpay and a clock that can be moved. */
const session = vi.hoisted(() => ({ id: "", email: "", name: "O", sessionVersion: 1 }));
/** Stands in for Razorpay: remembers what it was told and answers what the test wants. */
const razorpay = vi.hoisted(() => ({ made: [] as { id: string; amount: number; startsAt: Date | null }[], cancelled: [] as [string, boolean][], states: new Map<string, unknown>(), down: false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));
vi.mock("@/lib/bad-signatures", () => ({ countBadSignature: vi.fn() }));
vi.mock("@/lib/billing/provider", async (real) => {
  const provider: BillingProvider = {
    name: "RAZORPAY",
    createSubscription: async ({ amountInPaise, startsAt }) => {
      if (razorpay.down) throw new Error("no answer");
      const id = `sub_${Math.random().toString(36).slice(2)}`;
      razorpay.made.push({ id, amount: amountInPaise, startsAt });
      return { id, url: `https://pay.example/${id}` };
    },
    cancelSubscription: async (id, atEnd) => {
      if (razorpay.down) throw new Error("no answer");
      razorpay.cancelled.push([id, atEnd]);
    },
    fetchSubscription: async (id) => (razorpay.states.get(id) as ProviderState) ?? { status: "created", charges: [] },
  };
  return { ...(await real<object>()), getBillingProvider: () => provider, billingProviderNamed: (name: string) => (name === "RAZORPAY" ? provider : null) };
});

import { GET as invoicePdf } from "@/app/api/stores/[storeId]/billing/invoices/[invoiceId]/pdf/route";
import { POST } from "@/app/api/webhooks/razorpay/billing/route";
import { cancelSubscriptionAction, subscribeToPlanAction } from "@/lib/actions/billing-actions";
import { setCustomDomainAction } from "@/lib/actions/domain-actions";
import { inviteStaffAction } from "@/lib/actions/staff-actions";
import { computeRazorpaySignature, getRazorpayWebhookSecret } from "@/lib/billing/provider";
import { loadPlanState, sweepSubscriptions as sweepAll, tellProvider } from "@/lib/billing/subscriptions";
import { sweepBillingEvents } from "@/lib/billing/webhook";
import { checkStorefrontGate } from "@/lib/storefront-gate";

const DAY = 86_400_000;
const run = Date.now();
let n = 0;
const users: string[] = [];
const stores: string[] = [];
const sweepSubscriptions = (now = new Date()) => sweepAll(now, stores);
const form = (values: Record<string, string>) => {
  const fd = new FormData();
  Object.entries(values).forEach(([k, v]) => fd.set(k, v));
  return fd;
};

describe("Billing of merchants", () => {
  const plan = (key: string) => prisma.plan.findUniqueOrThrow({ where: { key } });
  const sub = (storeId: string) => prisma.subscription.findUniqueOrThrow({ where: { storeId }, include: { plan: true } });

  async function newStore(data: Record<string, unknown> = {}, planKey = "growth") {
    const name = `bil-${run}-${++n}`;
    const user = await prisma.user.create({ data: { email: `${name}@test.local`, name: "Owner" } });
    users.push(user.id);
    Object.assign(session, { id: user.id, email: user.email });
    const template = await prisma.template.findFirstOrThrow();
    const trialEndsAt = new Date(Date.now() + 14 * DAY);
    const store = await prisma.store.create({
      data: {
        ownerId: user.id, name, subdomain: name, templateId: template.id, theme: {}, status: "ACTIVE", members: { create: { userId: user.id, role: "OWNER" } }, profile: { create: { stateCode: "29", businessLegalName: "Neel Traders" } },
        subscription: { create: { planId: (await plan(planKey)).id, status: "TRIALING", provider: "MOCK", trialEndsAt, currentPeriodEnd: trialEndsAt, ...data } },
      },
    });
    stores.push(store.id);
    return store;
  }
  /** Chooses a plan; returns what was made at Razorpay. */
  async function choose(storeId: string, planKey: string, billingCycle = "MONTHLY", couponCode = "") {
    const { id } = await plan(planKey);
    await expect(subscribeToPlanAction(storeId, { error: null }, form({ planId: id, billingCycle, couponCode }))).rejects.toThrow(/^REDIRECT:https:\/\/pay\.example/);
    return razorpay.made.at(-1)!;
  }
  async function send(event: string, id: string, more: { payment?: Record<string, unknown>; start?: Date; end?: Date; at?: Date; eventId?: string } = {}) {
    const s = (d?: Date) => (d ? Math.floor(d.getTime() / 1000) : undefined);
    const body = JSON.stringify({
      event, created_at: s(more.at ?? new Date()),
      payload: { subscription: { entity: { id, current_start: s(more.start), current_end: s(more.end) } }, ...(more.payment ? { payment: { entity: { id: `pay_${run}_${++n}`, currency: "INR", status: "captured", ...more.payment } } } : {}) },
    });
    const res = await POST(new Request("http://localhost/api/webhooks/razorpay/billing", { method: "POST", body, headers: { "x-razorpay-signature": computeRazorpaySignature(body, getRazorpayWebhookSecret()), "x-razorpay-event-id": more.eventId ?? `evt_${run}_${++n}` } }));
    return { status: res.status, ...(await res.json()) };
  }
  const settle = async (storeId: string) => tellProvider((await sub(storeId)).id);
  const mails = async (storeId: string) => (await prisma.notificationLog.findMany({ where: { storeId, eventType: { startsWith: "PLAN_" } }, orderBy: { createdAt: "asc" } })).map((m) => m.eventType);
  const gate = async (subdomain: string) => (await checkStorefrontGate(subdomain))?.status ?? 200;

  beforeEach(() => {
    vi.stubEnv("SHOPIT_GSTIN", "29AAACS1234A1Z5");
    Object.assign(razorpay, { made: [], cancelled: [], down: false });
    razorpay.states.clear();
  });
  afterAll(async () => {
    await prisma.payment.deleteMany({ where: { subscription: { storeId: { in: stores } } } });
    await prisma.billingInvoice.deleteMany({ where: { storeId: { in: stores } } });
    await prisma.webhookEventLog.deleteMany({ where: { provider: "razorpay-billing" } });
    await prisma.subscription.deleteMany({ where: { storeId: { in: stores } } });
    await prisma.store.deleteMany({ where: { id: { in: stores } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("a plan changes only after a verified payment of exactly the shown amount", async () => {
    const store = await newStore({ status: "EXPIRED", trialEndsAt: new Date(Date.now() - DAY), currentPeriodEnd: null }, "growth");
    expect(await gate(store.subdomain)).toBe(503);
    const pro = await choose(store.id, "pro", "MONTHLY", "LAUNCH20");
    // 1,999 less 20 per cent, plus 18 per cent GST.
    expect(pro).toMatchObject({ amount: 188706, startsAt: null });
    expect(await sub(store.id)).toMatchObject({ status: "EXPIRED", plan: { key: "growth" } });
    await send("subscription.authenticated", pro.id);
    await send("subscription.activated", pro.id);
    expect(await sub(store.id)).toMatchObject({ status: "EXPIRED", plan: { key: "growth" } });
    await send("subscription.charged", pro.id, { payment: { amount: 159920 } });
    await send("subscription.charged", pro.id, { payment: { amount: 188706, currency: "USD" } });
    await send("subscription.charged", pro.id, { payment: { amount: 188706, status: "failed" } });
    expect(await gate(store.subdomain)).toBe(503);
    expect(await prisma.webhookEventLog.count({ where: { provider: "razorpay-billing", status: "FAILED", errorMessage: { contains: "The plan did not change" } } })).toBe(2);

    const redeemed = (await prisma.planCoupon.findUniqueOrThrow({ where: { code: "LAUNCH20" } })).redeemedCount;
    const end = new Date(Math.floor(Date.now() / 1000) * 1000 + 30 * DAY);
    const message = { payment: { id: `pay_first_${run}`, amount: 188706 }, start: new Date(), end, eventId: `evt_first_${run}` };
    // The same message twice at the same moment, once more later, and the same payment in another message.
    const both = await Promise.all([send("subscription.charged", pro.id, message), send("subscription.charged", pro.id, message)]);
    expect(both.map((r) => r.deduplicated).sort()).toEqual([false, true]);
    await send("subscription.charged", pro.id, { ...message, eventId: undefined });
    expect(await sub(store.id)).toMatchObject({ status: "ACTIVE", currentPeriodEnd: end, provider: "RAZORPAY", plan: { key: "pro" } });
    expect(await gate(store.subdomain)).toBe(200);
    const [invoice, ...others] = await prisma.billingInvoice.findMany({ where: { storeId: store.id } });
    expect(others).toEqual([]);
    expect(invoice).toMatchObject({ subtotalInPaise: 159920, discountInPaise: 39980, gstInPaise: 28786, cgstInPaise: 14393, sgstInPaise: 14393, igstInPaise: 0, totalInPaise: 188706, couponCode: "LAUNCH20" });
    expect(invoice.invoiceNumber).toMatch(/^SHP\/\d{4}\/\d{6}$/);
    expect((await prisma.planCoupon.findUniqueOrThrow({ where: { code: "LAUNCH20" } })).redeemedCount).toBe(redeemed + 1);

    // The next month: a new invoice with the next number; the code is not counted again.
    await send("subscription.charged", pro.id, { payment: { amount: 188706 }, start: end, end: new Date(end.getTime() + 30 * DAY) });
    const numbers = (await prisma.billingInvoice.findMany({ where: { storeId: store.id }, orderBy: { invoiceNumber: "asc" } })).map((i) => Number(i.invoiceNumber.slice(-6)));
    expect(numbers[1]).toBe(numbers[0] + 1);
    expect((await prisma.planCoupon.findUniqueOrThrow({ where: { code: "LAUNCH20" } })).redeemedCount).toBe(redeemed + 1);

    const pdf = await invoicePdf(new Request("http://x"), { params: Promise.resolve({ storeId: store.id, invoiceId: invoice.id }) });
    const text = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
    for (const part of ["TAX INVOICE", invoice.invoiceNumber, "29AAACS1234A1Z5", "Neel Traders", "CGST 9%", "1,887.06"]) expect(text).toContain(part);
    const other = await newStore();
    expect((await invoicePdf(new Request("http://x"), { params: Promise.resolve({ storeId: other.id, invoiceId: invoice.id }) })).status).toBe(404);
  });

  it("refuses unsigned messages and answers messages it does not use", async () => {
    const res = await POST(new Request("http://localhost/x", { method: "POST", body: "{}", headers: { "x-razorpay-signature": "bad" } }));
    expect(res.status).toBe(401);
    expect(await send("subscription.charged", "sub_unknown", { payment: { amount: 1 } })).toMatchObject({ status: 200 });
    expect(await send("subscription.updated", "sub_unknown")).toMatchObject({ status: 200 });
  });

  it("a plan chosen during the trial starts after it, and the trial counts to its last day", async () => {
    const store = await newStore();
    const { trialEndsAt } = await sub(store.id);
    const made = await choose(store.id, "starter", "YEARLY");
    expect(made).toMatchObject({ amount: 565220, startsAt: trialEndsAt });
    await send("subscription.authenticated", made.id);
    expect(await sub(store.id)).toMatchObject({ status: "TRIALING", plan: { key: "growth" } });
    expect((await loadPlanState(store.id))!.next).toMatchObject({ planName: "Starter", cycle: "YEARLY" });
    expect((await subscribeToPlanAction(store.id, { error: null }, form({ planId: (await plan("starter")).id, billingCycle: "YEARLY" }))).error).toMatch(/already/);
    // No reminder: everything is arranged. On the last day the shop stays open until the payment is there.
    await sweepSubscriptions(new Date(trialEndsAt!.getTime() - DAY));
    expect(await mails(store.id)).toEqual([]);
    await sweepSubscriptions(new Date(trialEndsAt!.getTime() + 1000));
    expect(await sub(store.id)).toMatchObject({ status: "PAST_DUE" });
    expect(await gate(store.subdomain)).toBe(200);
    await send("subscription.charged", made.id, { payment: { amount: 565220 } });
    expect(await sub(store.id)).toMatchObject({ status: "ACTIVE", billingCycle: "YEARLY", graceEndsAt: null, plan: { key: "starter" } });
  });

  it("trial: reminders, pause, and open again within the same moment as the payment", async () => {
    const store = await newStore();
    const end = (await sub(store.id)).trialEndsAt!.getTime();
    await sweepSubscriptions(new Date(end - 4 * DAY));
    expect(await mails(store.id)).toEqual([]);
    for (const hours of [71, 70, 23, 22]) await sweepSubscriptions(new Date(end - hours * 3_600_000));
    expect(await mails(store.id)).toEqual(["PLAN_TRIAL_ENDING", "PLAN_TRIAL_ENDING"]);
    await sweepSubscriptions(new Date(end + 1000));
    await sweepSubscriptions(new Date(end + DAY));
    expect(await sub(store.id)).toMatchObject({ status: "EXPIRED" });
    expect((await mails(store.id)).at(-1)).toBe("PLAN_TRIAL_ENDED");
    expect(await mails(store.id)).toHaveLength(3);
    expect(await gate(store.subdomain)).toBe(503);
    await prisma.subscription.update({ where: { storeId: store.id }, data: { trialEndsAt: new Date(Date.now() - DAY) } });
    const made = await choose(store.id, "growth");
    await send("subscription.charged", made.id, { payment: { amount: made.amount } });
    expect(await gate(store.subdomain)).toBe(200);
  });

  it("failed renewal: seven days, pause, recovery; old and repeated messages change nothing", async () => {
    const store = await newStore({ status: "EXPIRED", trialEndsAt: null, currentPeriodEnd: null });
    const made = await choose(store.id, "growth");
    const before = new Date(Date.now() - 60_000);
    await send("subscription.charged", made.id, { payment: { amount: made.amount } });
    // Written before the payment, arrived after it.
    await send("subscription.pending", made.id, { at: before });
    expect((await sub(store.id)).status).toBe("ACTIVE");
    await send("subscription.pending", made.id, { at: new Date(Date.now() + 2000) });
    const late = await sub(store.id);
    expect(late.status).toBe("PAST_DUE");
    expect(Math.round((late.graceEndsAt!.getTime() - Date.now()) / DAY)).toBe(7);
    expect(await gate(store.subdomain)).toBe(200);
    // The provider gives up earlier; the seven days stay seven, and there is one mail.
    await send("subscription.halted", made.id, { at: new Date(Date.now() + 3000) });
    expect((await sub(store.id)).graceEndsAt).toEqual(late.graceEndsAt);
    expect((await mails(store.id)).filter((m) => m === "PLAN_PAYMENT_FAILED")).toHaveLength(1);
    await sweepSubscriptions(new Date(late.graceEndsAt!.getTime() + 1000));
    expect(await gate(store.subdomain)).toBe(503);
    // Another way to pay: the old one is stopped at once, so it can never be charged again.
    const again = await choose(store.id, "growth");
    await send("subscription.charged", again.id, { payment: { amount: again.amount } });
    await settle(store.id);
    expect(await gate(store.subdomain)).toBe(200);
    expect(razorpay.cancelled).toContainEqual([made.id, false]);
  });

  it("never two live subscriptions: change of plan, unused links, and a payment on a replaced link", async () => {
    const store = await newStore({ status: "EXPIRED", trialEndsAt: null, currentPeriodEnd: null });
    const unused = await choose(store.id, "starter");
    const growth = await choose(store.id, "growth");
    await settle(store.id);
    expect(razorpay.cancelled).toContainEqual([unused.id, false]);
    await send("subscription.charged", growth.id, { payment: { amount: growth.amount } });
    const paidUntil = (await sub(store.id)).currentPeriodEnd!;

    // Paid on the old link all the same: booked, reported, and the plan stays.
    await send("subscription.charged", unused.id, { payment: { amount: unused.amount } });
    expect(await sub(store.id)).toMatchObject({ status: "ACTIVE", plan: { key: "growth" }, providerSubscriptionId: growth.id });
    expect(await prisma.webhookEventLog.count({ where: { provider: "razorpay-billing", status: "FAILED", errorMessage: { contains: "Send this payment back" } } })).toBe(1);

    const pro = await choose(store.id, "pro");
    expect(pro.startsAt).toEqual(paidUntil);
    await send("subscription.authenticated", pro.id);
    await settle(store.id);
    expect(razorpay.cancelled).toContainEqual([growth.id, true]);
    expect(await sub(store.id)).toMatchObject({ plan: { key: "growth" }, status: "ACTIVE" });
    // Razorpay reports the end of the old one; the new one pays.
    await send("subscription.cancelled", growth.id);
    expect(await sub(store.id)).toMatchObject({ status: "ACTIVE", cancelAtPeriodEnd: false });
    await send("subscription.charged", pro.id, { payment: { amount: pro.amount }, start: paidUntil, end: new Date(paidUntil.getTime() + 30 * DAY) });
    expect(await sub(store.id)).toMatchObject({ plan: { key: "pro" }, providerSubscriptionId: pro.id });
    const live = (await prisma.payment.findMany({ where: { subscription: { storeId: store.id }, status: { in: ["PENDING", "SUCCESS"] } } })).filter((p) => !(p.rawResponse as { closed?: boolean }).closed);
    expect(live.map((p) => p.providerOrderId)).toEqual([pro.id]);
  });

  it("cancel: open to the end of the paid time, then paused; the provider is told again when it was down", async () => {
    const store = await newStore({ status: "EXPIRED", trialEndsAt: null, currentPeriodEnd: null });
    const made = await choose(store.id, "growth");
    await send("subscription.charged", made.id, { payment: { amount: made.amount } });
    razorpay.down = true;
    expect((await cancelSubscriptionAction(store.id)).success).toMatch(/stays open until/);
    expect(razorpay.cancelled).toEqual([]);
    razorpay.down = false;
    await sweepSubscriptions();
    await sweepSubscriptions();
    expect(razorpay.cancelled).toEqual([[made.id, true]]);
    expect((await cancelSubscriptionAction(store.id)).error).toMatch(/nothing to cancel/);
    const state = await sub(store.id);
    expect(await gate(store.subdomain)).toBe(200);
    await sweepSubscriptions(new Date(state.currentPeriodEnd!.getTime() + 1000));
    expect(await gate(store.subdomain)).toBe(503);
    // On trial without a plan there is nothing to cancel.
    expect((await cancelSubscriptionAction((await newStore()).id)).error).toMatch(/nothing to cancel/);
  });

  it("lost messages: the hourly job finds the payment, or that it is missing", async () => {
    const store = await newStore({ status: "EXPIRED", trialEndsAt: null, currentPeriodEnd: null });
    const made = await choose(store.id, "growth");
    const charge = { paymentId: `pay_lost_${run}`, amountInPaise: made.amount, currency: "INR", periodStart: new Date(), periodEnd: new Date(Date.now() + 30 * DAY) };
    razorpay.states.set(made.id, { status: "active", charges: [charge] });
    await sweepSubscriptions();
    expect(await sub(store.id)).toMatchObject({ status: "ACTIVE", plan: { key: "growth" } });
    const end = (await sub(store.id)).currentPeriodEnd!;
    // A day of patience after the end of the month, then the seven days start.
    await sweepSubscriptions(new Date(end.getTime() + 3_600_000));
    expect((await sub(store.id)).status).toBe("ACTIVE");
    await sweepSubscriptions(new Date(end.getTime() + 25 * 3_600_000));
    expect(await sub(store.id)).toMatchObject({ status: "PAST_DUE", graceEndsAt: new Date(end.getTime() + 7 * DAY) });

    await prisma.webhookEventLog.create({ data: { provider: "razorpay-billing", eventId: `stuck_${run}`, eventType: "subscription.updated", status: "RECEIVED", payload: { type: "subscription.updated", providerSubscriptionId: made.id, at: new Date().toISOString(), charge: null }, receivedAt: new Date(Date.now() - 120_000) } });
    expect(await sweepBillingEvents()).toBe(1);
    expect(await sweepBillingEvents()).toBe(0);
  });

  it("when the payment page cannot be made, nothing changes and the merchant is told", async () => {
    const store = await newStore();
    razorpay.down = true;
    const result = await subscribeToPlanAction(store.id, { error: null }, form({ planId: (await plan("pro")).id, billingCycle: "MONTHLY" }));
    expect(result.error).toMatch(/Nothing was charged/);
    expect(await sub(store.id)).toMatchObject({ status: "TRIALING", plan: { key: "growth" } });
    expect((await subscribeToPlanAction(store.id, { error: null }, form({ planId: (await plan("pro")).id, billingCycle: "MONTHLY", couponCode: "NOPE" }))).error).toMatch(/not valid/);
  });

  it("limits follow the plan in use, and a smaller plan is refused while the shop is larger", async () => {
    const store = await newStore();
    expect((await setCustomDomainAction(store.id, { error: null }, form({ domain: `shop-${run}.example.com` }))).error).toBeNull();
    expect((await subscribeToPlanAction(store.id, { error: null }, form({ planId: (await plan("starter")).id, billingCycle: "MONTHLY" }))).error).toMatch(/Custom domain/i);
    await prisma.domain.deleteMany({ where: { storeId: store.id } });
    await prisma.subscription.update({ where: { storeId: store.id }, data: { planId: (await plan("starter")).id, status: "ACTIVE", currentPeriodEnd: new Date(Date.now() + DAY) } });
    expect((await setCustomDomainAction(store.id, { error: null }, form({ domain: `shop-${run}.example.com` }))).error).toBeTruthy();
    expect((await inviteStaffAction(store.id, { error: null, inviteUrl: null }, form({ email: `x${run}@test.local`, role: "ORDER_STAFF" }))).error).toMatch(/Upgrade/i);
  });
});
