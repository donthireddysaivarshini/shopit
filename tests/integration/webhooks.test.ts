import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { buildMockWebhookCall } from "@/lib/phonepe/client";
import { POST as orderWebhookPost } from "@/app/api/webhooks/phonepe/order/route";
import { POST as subWebhookPost } from "@/app/api/webhooks/phonepe/subscription/route";

describe("PhonePe webhook idempotency & validation (Integration)", () => {
  const suffix = `wh_${Date.now()}`;
  let userId: string;
  let storeId: string;
  let productId: string;
  let orderId: string;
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

    const product = await prisma.product.create({
      data: {
        storeId,
        name: "Test Beans",
        slug: `beans-${suffix}`,
        description: "Desc",
        priceInPaise: 50000,
        inventory: 5,
      },
    });
    productId = product.id;

    const order = await prisma.order.create({
      data: {
        storeId,
        orderNumber: `SO-${suffix}`,
        status: "PENDING_PAYMENT",
        customerName: "Test Buyer",
        customerEmail: "buyer@test.local",
        customerPhone: "9876543210",
        shippingAddress: { addressLine: "1 MG Rd", city: "Bengaluru", pincode: "560001" },
        subtotalInPaise: 100000,
        totalInPaise: 100000,
        items: {
          create: {
            productId,
            productNameSnapshot: "Test Beans",
            priceInPaiseSnapshot: 50000,
            quantity: 2,
          },
        },
      },
    });
    orderId = order.id;

    await prisma.payment.create({
      data: {
        purpose: "STOREFRONT_ORDER",
        status: "INITIATED",
        amountInPaise: 100000,
        merchantTransactionId: `ord_${orderId}`,
        orderId,
      },
    });

    const sub = await prisma.subscription.create({
      data: { storeId, planId, status: "PENDING" },
    });
    subscriptionId = sub.id;
  });

  afterAll(async () => {
    const paymentOr = [orderId ? { orderId } : null, subscriptionId ? { subscriptionId } : null].filter(
      (x): x is { orderId: string } | { subscriptionId: string } => x !== null
    );
    if (paymentOr.length > 0) {
      await prisma.payment.deleteMany({ where: { OR: paymentOr } });
    }
    if (storeId) {
      await prisma.order.deleteMany({ where: { storeId } });
      await prisma.subscription.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });

  it("rejects malformed JSON and invalid signatures with 400", async () => {
    const badJsonReq = new Request("http://localhost:3000/api/webhooks/phonepe/order", {
      method: "POST",
      body: "{not-json",
    });
    expect((await orderWebhookPost(badJsonReq)).status).toBe(400);

    const badSigReq = new Request("http://localhost:3000/api/webhooks/phonepe/order", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-VERIFY": "deadbeef###1" },
      body: JSON.stringify({ response: Buffer.from("{}").toString("base64") }),
    });
    expect((await orderWebhookPost(badSigReq)).status).toBe(400);
  });

  it("rejects amount mismatch on order webhook", async () => {
    const { body, headers } = buildMockWebhookCall({
      merchantTransactionId: `ord_${orderId}`,
      transactionId: "TXN_BAD_AMT",
      amount: 100,
      state: "COMPLETED",
    });

    const res = await orderWebhookPost(
      new Request("http://localhost:3000/api/webhooks/phonepe/order", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      })
    );
    expect(res.status).toBe(400);
  });

  it("deduplicates replayed COMPLETED order webhooks so inventory decrements once", async () => {
    const { body, headers } = buildMockWebhookCall({
      merchantTransactionId: `ord_${orderId}`,
      transactionId: "TXN_OK_1",
      amount: 100000,
      state: "COMPLETED",
    });

    const req1 = new Request("http://localhost:3000/api/webhooks/phonepe/order", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    const res1 = await orderWebhookPost(req1);
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ received: true, deduplicated: false });

    const req2 = new Request("http://localhost:3000/api/webhooks/phonepe/order", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    const res2 = await orderWebhookPost(req2);
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ received: true, deduplicated: true });

    const updatedProduct = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    expect(updatedProduct.inventory).toBe(3); // 5 - 2 once, NOT 1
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
