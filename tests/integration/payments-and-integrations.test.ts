import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { signMockPaymentWebhook } from "@/lib/payments/mock";
import { POST as unifiedWebhookPost } from "@/app/api/webhooks/payments/[provider]/[storeId]/route";

let mockActorUserId = "";
vi.mock("@/lib/dal", () => ({
  ForbiddenError: class ForbiddenError extends Error {},
  requireStorePermission: async () => ({ user: { id: mockActorUserId }, role: "OWNER" }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { processOrderRefundAction } from "@/lib/actions/integration-actions";

describe("Phase 11 Unified Payment Webhook, Idempotency & Refund Guard (Integration)", () => {
  const suffix = `p11_${Date.now()}`;
  let userId: string;
  let storeId: string;
  let productId: string;
  let orderId: string;
  let paymentId: string;

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P11 Owner", passwordHash: "x" },
    });
    userId = user.id;
    mockActorUserId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `P11 Store ${suffix}`,
        subdomain: suffix,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeId = store.id;

    const product = await prisma.product.create({
      data: {
        storeId,
        name: "P11 Coffee",
        slug: `p11-coffee-${suffix}`,
        description: "Desc",
        priceInPaise: 40000,
        inventory: 5,
      },
    });
    productId = product.id;

    const order = await prisma.order.create({
      data: {
        storeId,
        orderNumber: `SO-${suffix}`,
        status: "PENDING_PAYMENT",
        customerName: "P11 Buyer",
        customerEmail: "p11@test.local",
        customerPhone: "9876543210",
        shippingAddress: { addressLine: "1 MG Rd", city: "Bengaluru", pincode: "560001" },
        subtotalInPaise: 80000,
        totalInPaise: 80000,
        items: {
          create: {
            productId,
            productNameSnapshot: "P11 Coffee",
            priceInPaiseSnapshot: 40000,
            quantity: 2,
          },
        },
      },
    });
    orderId = order.id;

    const payment = await prisma.payment.create({
      data: {
        storeId,
        purpose: "STOREFRONT_ORDER",
        provider: "MOCK",
        status: "INITIATED",
        amountInPaise: 80000,
        merchantTransactionId: `ord_${orderId}`,
        orderId,
      },
    });
    paymentId = payment.id;

    await prisma.merchantIntegration.create({
      data: {
        storeId,
        provider: "MOCK",
        category: "PAYMENT",
        isEnabled: true,
        isTestMode: true,
        credentialsEnc: "",
        credentialMask: "Mock Gateway",
      },
    });
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.activityLog.deleteMany({ where: { storeId } });
      await prisma.webhookEventLog.deleteMany({ where: { storeId } });
      await prisma.refund.deleteMany({ where: { storeId } });
      await prisma.payment.deleteMany({ where: { storeId } });
      await prisma.merchantIntegration.deleteMany({ where: { storeId } });
      await prisma.order.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("rejects bad signature (401) and amount mismatch (400)", async () => {
    const body = JSON.stringify({
      eventId: `evt_bad_${suffix}`,
      merchantTransactionId: `ord_${orderId}`,
      amountInPaise: 80000,
      status: "COMPLETED",
    });
    const badSig = await unifiedWebhookPost(
      new Request(`http://localhost:3000/api/webhooks/payments/mock/${storeId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-mock-signature": "bad" },
        body,
      }),
      { params: Promise.resolve({ provider: "mock", storeId }) }
    );
    expect(badSig.status).toBe(401);

    const amtBody = JSON.stringify({
      eventId: `evt_amt_${suffix}`,
      merchantTransactionId: `ord_${orderId}`,
      amountInPaise: 100,
      status: "COMPLETED",
    });
    const badAmt = await unifiedWebhookPost(
      new Request(`http://localhost:3000/api/webhooks/payments/mock/${storeId}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-mock-signature": signMockPaymentWebhook(amtBody),
        },
        body: amtBody,
      }),
      { params: Promise.resolve({ provider: "mock", storeId }) }
    );
    expect(badAmt.status).toBe(400);
  });

  it("deduplicates unified COMPLETED webhook so inventory decrements exactly once", async () => {
    const body = JSON.stringify({
      eventId: `evt_ok_${suffix}`,
      merchantTransactionId: `ord_${orderId}`,
      providerPaymentId: `MOCKPAY_${suffix}`,
      amountInPaise: 80000,
      status: "COMPLETED",
    });
    const headers = {
      "Content-Type": "application/json",
      "x-mock-signature": signMockPaymentWebhook(body),
    };

    const res1 = await unifiedWebhookPost(
      new Request(`http://localhost:3000/api/webhooks/payments/mock/${storeId}`, { method: "POST", headers, body }),
      { params: Promise.resolve({ provider: "mock", storeId }) }
    );
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ received: true, deduplicated: false });

    const res2 = await unifiedWebhookPost(
      new Request(`http://localhost:3000/api/webhooks/payments/mock/${storeId}`, { method: "POST", headers, body }),
      { params: Promise.resolve({ provider: "mock", storeId }) }
    );
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ received: true, deduplicated: true });

    const prod = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    expect(prod.inventory).toBe(3);

    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(payment.status).toBe("SUCCESS");
    expect(payment.verifiedAt).not.toBeNull();
  });

  it("supports partial refund and rejects over-refund exceeding captured payment amount", async () => {
    const r1 = await processOrderRefundAction(storeId, orderId, 30000, "Partial refund");
    expect(r1.ok).toBe(true);

    const r2 = await processOrderRefundAction(storeId, orderId, 60000, "Exceeds balance");
    expect(r2.ok).toBe(false);
    expect(r2.error).toMatch(/exceeds remaining refundable balance/i);

    const r3 = await processOrderRefundAction(storeId, orderId, 50000, "Remaining balance");
    expect(r3.ok).toBe(true);
  });
});
