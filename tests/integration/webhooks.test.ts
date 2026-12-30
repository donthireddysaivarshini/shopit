import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { buildMockWebhookCall } from "@/lib/phonepe/client";
import { POST as subWebhookPost } from "@/app/api/webhooks/phonepe/subscription/route";

describe("PhonePe webhook idempotency & validation (Integration)", () => {
  const suffix = `wh_${Date.now()}`;
  let userId: string;
  let storeId: string;
  let subscriptionId: string;
  let planId: string;
  let planPrice: number;

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const plan = await prisma.plan.findFirstOrThrow();
    planId = plan.id;
    planPrice = plan.priceInPaise;

    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "Webhook Tester", passwordHash: "x" },
    });
    userId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `WH Store ${suffix}`,
        subdomain: suffix,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "DRAFT",
      },
    });
    storeId = store.id;

    const sub = await prisma.subscription.create({
      data: { storeId, planId, status: "PENDING" },
    });
    subscriptionId = sub.id;
  });

  afterAll(async () => {
    const paymentOr = [subscriptionId ? { subscriptionId } : null].filter(
      (x): x is { subscriptionId: string } => x !== null
    );
    if (paymentOr.length > 0) {
      await prisma.payment.deleteMany({ where: { OR: paymentOr } });
    }
    if (storeId) {
      await prisma.subscription.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });

  it("rejects mismatched subscription amounts and deduplicates replayed subscription activations", async () => {
    const badCall = buildMockWebhookCall({
      merchantSubscriptionId: `sub_${subscriptionId}`,
      merchantTransactionId: `sub_${subscriptionId}_mandate`,
      transactionId: "SUB_BAD",
      amount: 100,
      state: "COMPLETED",
    });
    const badRes = await subWebhookPost(
      new Request("http://localhost:3000/api/webhooks/phonepe/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...badCall.headers },
        body: JSON.stringify(badCall.body),
      })
    );
    expect(badRes.status).toBe(400);

    const okCall = buildMockWebhookCall({
      merchantSubscriptionId: `sub_${subscriptionId}`,
      merchantTransactionId: `sub_${subscriptionId}_mandate`,
      transactionId: "SUB_OK",
      amount: planPrice,
      state: "COMPLETED",
    });

    const res1 = await subWebhookPost(
      new Request("http://localhost:3000/api/webhooks/phonepe/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...okCall.headers },
        body: JSON.stringify(okCall.body),
      })
    );
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ received: true, deduplicated: false });

    const res2 = await subWebhookPost(
      new Request("http://localhost:3000/api/webhooks/phonepe/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...okCall.headers },
        body: JSON.stringify(okCall.body),
      })
    );
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ received: true, deduplicated: true });

    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    expect(store.status).toBe("ACTIVE");
  });
});
