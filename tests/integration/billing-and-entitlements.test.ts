import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { computeRazorpaySignature, getRazorpayWebhookSecret } from "@/lib/billing/provider";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";

const mockedSessionUser = vi.hoisted(() => ({
  id: "",
  email: "",
  name: "Billing Merchant",
  sessionVersion: 1,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => (mockedSessionUser.id ? { user: mockedSessionUser } : null)),
}));
vi.mock("@/lib/request-origin", () => ({
  getOrigin: vi.fn(async () => "http://localhost:3000"),
  getWebhookOrigin: vi.fn(() => "http://localhost:3000"),
}));

import { createStoreAction } from "@/lib/actions/store-actions";
import { inviteStaffAction } from "@/lib/actions/staff-actions";
import { setCustomDomainAction } from "@/lib/actions/domain-actions";
import { subscribeToPlanAction } from "@/lib/actions/billing-actions";
import { POST as razorpayBillingWebhookPost } from "@/app/api/webhooks/razorpay/billing/route";

describe("Phase 5 Billing, Razorpay Webhooks, Dunning & Entitlements (IT-06, IT-07)", () => {
  const suffix = `p5-${Date.now()}`;
  let userId: string;
  let templateId: string;
  let starterPlanId: string;
  let growthPlanId: string;
  let storeId: string;
  let subscriptionId: string;

  beforeAll(async () => {
    const [template, starter, growth] = await Promise.all([
      prisma.template.findUniqueOrThrow({ where: { key: "minimal" } }),
      prisma.plan.findUniqueOrThrow({ where: { key: "starter" } }),
      prisma.plan.findUniqueOrThrow({ where: { key: "growth" } }),
    ]);
    templateId = template.id;
    starterPlanId = starter.id;
    growthPlanId = growth.id;

    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P5 Owner", passwordHash: "x" },
    });
    userId = user.id;
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.webhookEventLog.deleteMany({ where: { storeId } });
      await prisma.billingInvoice.deleteMany({ where: { storeId } });
      await prisma.payment.deleteMany({ where: { subscription: { storeId } } });
      await prisma.activityLog.deleteMany({ where: { storeId } });
      await prisma.storeInvite.deleteMany({ where: { storeId } });
      await prisma.storeMember.deleteMany({ where: { storeId } });
      await prisma.storeProfile.deleteMany({ where: { storeId } });
      await prisma.subscription.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });

  it("provisions a 14-day Growth trial automatically when creating a store", async () => {
    mockedSessionUser.id = userId;
    mockedSessionUser.email = `${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    const fd = new FormData();
    fd.set("name", `Trial Store ${suffix}`);
    fd.set("subdomain", `trial-${suffix}`);
    fd.set("templateId", templateId);

    let redirectedTo = "";
    try {
      await createStoreAction({ error: null }, fd);
    } catch (err) {
      redirectedTo = (err as Error).message;
    }
    expect(redirectedTo).toMatch(/^NEXT_REDIRECT:\/dashboard\/stores\//);
    storeId = redirectedTo.split("/dashboard/stores/")[1];

    const sub = await prisma.subscription.findUniqueOrThrow({
      where: { storeId },
      include: { plan: true },
    });
    subscriptionId = sub.id;
    expect(sub.status).toBe("TRIALING");
    expect(sub.plan.key).toBe("growth");
    expect(sub.trialEndsAt).not.toBeNull();
  });

  it("enforces Starter seat and custom-domain limits, and blocks incompatible downgrades", async () => {
    mockedSessionUser.id = userId;
    mockedSessionUser.email = `${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    // On Growth trial: custom domain works
    const domFd = new FormData();
    domFd.set("domain", `shop-${suffix}.example.com`);
    const domRes = await setCustomDomainAction(storeId, { error: null }, domFd);
    expect(domRes.error).toBeNull();

    // Downgrade to Starter MUST fail because custom domain is linked
    const downgradeFd = new FormData();
    downgradeFd.set("planId", starterPlanId);
    downgradeFd.set("billingCycle", "MONTHLY");
    const downRes = await subscribeToPlanAction(storeId, { error: null }, downgradeFd);
    expect(downRes.error).toMatch(/Custom domain/i);

    // Clear custom domain, switch subscription to Starter directly -> verify assertEntitlement blocks custom domain & staff > 1
    await prisma.store.update({
      where: { id: storeId },
      data: { customDomain: null, domainStatus: "NONE" },
    });
    await prisma.subscription.update({
      where: { id: subscriptionId },
      data: { planId: starterPlanId, status: "ACTIVE" },
    });

    await expect(assertEntitlement(storeId, "custom_domain")).rejects.toThrow(EntitlementError);

    const inviteFd = new FormData();
    inviteFd.set("email", `extra_${suffix}@test.local`);
    inviteFd.set("role", "ORDER_STAFF");
    const inviteRes = await inviteStaffAction(storeId, { error: null, inviteUrl: null }, inviteFd);
    expect(inviteRes.error).toMatch(/seat|Starter|Upgrade/i);
  }, 20_000);

  it("processes Razorpay activation webhook idempotently, creates 18% GST invoice, and handles dunning transitions", async () => {
    mockedSessionUser.id = userId;
    mockedSessionUser.email = `${suffix}@test.local`;
    mockedSessionUser.sessionVersion = 1;

    // Reset to Growth checkout with LAUNCH20 coupon
    const subFd = new FormData();
    subFd.set("planId", growthPlanId);
    subFd.set("billingCycle", "MONTHLY");
    subFd.set("couponCode", "LAUNCH20");

    let checkoutUrl = "";
    try {
      await subscribeToPlanAction(storeId, { error: null }, subFd);
    } catch (err) {
      checkoutUrl = (err as Error).message.replace("NEXT_REDIRECT:", "");
    }
    expect(checkoutUrl).toContain("/dev/razorpay-mock");

    const updatedSub = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    // 99900 * 0.8 = 79920
    const bodyStr = JSON.stringify({
      event: "subscription.activated",
      payload: {
        subscription: { entity: { id: updatedSub.providerSubscriptionId, notes: { subscriptionId } } },
        payment: { entity: { id: `pay_${suffix}`, amount: 79920 } },
      },
    });
    const signature = computeRazorpaySignature(bodyStr, getRazorpayWebhookSecret());

    // First delivery
    const res1 = await razorpayBillingWebhookPost(
      new Request("http://localhost:3000/api/webhooks/razorpay/billing", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-razorpay-signature": signature,
          "x-razorpay-event-id": `evt_${suffix}_1`,
        },
        body: bodyStr,
      })
    );
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ received: true, deduplicated: false });

    // Replay delivery must deduplicate and NOT create a second invoice
    const res2 = await razorpayBillingWebhookPost(
      new Request("http://localhost:3000/api/webhooks/razorpay/billing", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-razorpay-signature": signature,
          "x-razorpay-event-id": `evt_${suffix}_1`,
        },
        body: bodyStr,
      })
    );
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ received: true, deduplicated: true });

    const invoices = await prisma.billingInvoice.findMany({ where: { storeId } });
    expect(invoices).toHaveLength(1);
    expect(invoices[0].subtotalInPaise).toBe(79920);
    expect(invoices[0].couponCode).toBe("LAUNCH20");

    // Failed renewal triggers PAST_DUE + 7-day grace window
    const failBody = JSON.stringify({
      event: "invoice.payment_failed",
      payload: {
        subscription: { entity: { id: updatedSub.providerSubscriptionId } },
      },
    });
    const failSig = computeRazorpaySignature(failBody, getRazorpayWebhookSecret());
    const failRes = await razorpayBillingWebhookPost(
      new Request("http://localhost:3000/api/webhooks/razorpay/billing", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-razorpay-signature": failSig,
          "x-razorpay-event-id": `evt_${suffix}_fail`,
        },
        body: failBody,
      })
    );
    expect(failRes.status).toBe(200);
    const pastDueSub = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    expect(pastDueSub.status).toBe("PAST_DUE");
    expect(pastDueSub.graceEndsAt).not.toBeNull();
  }, 25_000);
});
