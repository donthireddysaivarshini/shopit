import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { visitStore } from "../lib/request-context";
import { buildMockWebhookCall } from "@/lib/phonepe/client";
import { POST as orderWebhookPost } from "@/app/api/webhooks/phonepe/order/route";
import { releaseExpiredStockReservations, reserveOrDeductStockTx } from "@/lib/inventory";

const mockedSessionUser = vi.hoisted(() => ({
  id: "",
  email: "",
  name: "Inventory Owner",
  sessionVersion: 1,
}));
const mockedCart = vi.hoisted(() => ({ items: [] as { productId: string; variantId?: string; quantity: number }[] }));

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
vi.mock("@/lib/cart", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/cart")>();
  return {
    ...actual,
    getCart: vi.fn(async () => mockedCart.items),
    clearCart: vi.fn(async () => {
      mockedCart.items = [];
    }),
  };
});
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("@/lib/request-origin", () => ({
  getOrigin: vi.fn(async () => "http://localhost:3000"),
  getWebhookOrigin: vi.fn(() => "http://localhost:3000"),
}));

import { checkoutAction } from "@/lib/actions/checkout-actions";
import { updateOrderStatusAction } from "@/lib/actions/order-actions";

describe("Phase 7 Concurrency, StockReservation Lifecycle & Restock (IT-02)", () => {
  const suffix = `inv-${Date.now()}`;
  let userId: string;
  let storeId: string;
  let productId: string;

  beforeAll(async () => {
    const [template, growth] = await Promise.all([
      prisma.template.findUniqueOrThrow({ where: { key: "minimal" } }),
      prisma.plan.findUniqueOrThrow({ where: { key: "growth" } }),
    ]);
    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P7 Owner", passwordHash: "x" },
    });
    userId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `Inv Store ${suffix}`,
        subdomain: suffix,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeId = store.id;
    visitStore(suffix);

    await prisma.storeMember.create({ data: { storeId, userId, role: "OWNER", isActive: true } });
    await prisma.subscription.create({ data: { storeId, planId: growth.id, status: "ACTIVE", provider: "MOCK" } });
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

    const prod = await prisma.product.create({
      data: {
        storeId,
        name: "Limited Drop Sneaker",
        slug: `sneaker-${suffix}`,
        description: "Only 1 pair in stock!",
        priceInPaise: 50000,
        inventory: 1,
        trackInventory: true,
        lowStockThreshold: 2,
      },
    });
    productId = prod.id;
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.stockReservation.deleteMany({ where: { storeId } });
      await prisma.payment.deleteMany({ where: { order: { storeId } } });
      await prisma.orderItem.deleteMany({ where: { order: { storeId } } });
      await prisma.order.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.merchantIntegration.deleteMany({ where: { storeId } });
      await prisma.activityLog.deleteMany({ where: { storeId } });
      await prisma.subscription.deleteMany({ where: { storeId } });
      await prisma.storeMember.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });

  it("allows strictly 1 winner out of 5 concurrent checkouts for the last 1 unit, and releases stock on FAILED payment", async () => {
    mockedCart.items = [{ productId, quantity: 1 }];

    const makeFd = (idx: number) => {
      const fd = new FormData();
      fd.set("customerName", `Shopper ${idx}`);
      fd.set("customerEmail", `s${idx}@example.com`);
      fd.set("customerPhone", "9876543210");
      fd.set("addressLine", "1 MG Road");
      fd.set("city", "Bengaluru");
      fd.set("pincode", "560001");
      fd.set("state", "Karnataka");
      fd.set("idempotencyKey", randomUUID());
      fd.set("paymentMethod", "MOCK");
      return fd;
    };

    const outcomes = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) => checkoutAction(suffix, { error: null }, makeFd(i)))
    );

    const redirects = outcomes.filter(
      (o): o is PromiseRejectedResult => o.status === "rejected" && String(o.reason).includes("/dev/phonepe-mock")
    );
    const outOfStockErrors = outcomes.filter(
      (o): o is PromiseFulfilledResult<{ error: string | null }> =>
        o.status === "fulfilled" && Boolean(o.value.error?.match(/out of stock|sold out|reserved/i))
    );

    if (redirects.length !== 1 || outOfStockErrors.length !== 4) {
      throw new Error(`Unexpected concurrent checkout outcomes: ${JSON.stringify(outcomes)}`);
    }
    expect(redirects).toHaveLength(1);
    expect(outOfStockErrors).toHaveLength(4);

    // Extract winning orderId from redirect URL and simulate FAILED webhook -> reservation releases!
    const redirectMsg = String(redirects[0].reason);
    const winningOrderId = new URLSearchParams(redirectMsg.split("?")[1]).get("merchantTransactionId")!.replace("ord_", "");

    const { body, headers } = buildMockWebhookCall({
      merchantTransactionId: `ord_${winningOrderId}`,
      transactionId: "TXN_FAIL_REL",
      amount: 50000,
      state: "FAILED",
    });
    const failRes = await orderWebhookPost(
      new Request("http://localhost:3000/api/webhooks/phonepe/order", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      })
    );
    expect(failRes.status).toBe(200);

    const activeReservations = await prisma.stockReservation.count({
      where: { productId, status: "ACTIVE" },
    });
    expect(activeReservations).toBe(0);
  }, 30_000);

  it("sweeps expired reservations and restocks PAID orders atomically once on cancellation", async () => {
    // Ensure a clean starting reservation state even if a prior case ever aborted early
    await prisma.stockReservation.updateMany({
      where: { productId, status: "ACTIVE" },
      data: { status: "RELEASED" },
    });

    // 1. Expired reservation ceases blocking new purchases and sweeps cleanly
    const staleOrder = await prisma.order.create({
      data: {
        storeId,
        orderNumber: `SO-EXP-${suffix}`,
        customerName: "Timeout Buyer",
        customerEmail: "timeout@example.com",
        customerPhone: "9876543210",
        shippingAddress: { addressLine: "St", city: "Pune", pincode: "411001" },
        subtotalInPaise: 50000,
        totalInPaise: 50000,
        status: "PENDING_PAYMENT",
      },
    });
    await prisma.stockReservation.create({
      data: {
        storeId,
        orderId: staleOrder.id,
        productId,
        quantity: 1,
        status: "ACTIVE",
        expiresAt: new Date(Date.now() - 60_000), // expired 1m ago
      },
    });

    const swept = await releaseExpiredStockReservations();
    expect(swept).toBeGreaterThanOrEqual(1);

    // 2. Immediate zero-total deduction then COMPLETED/PAID cancellation restocks once even under double cancel
    const liveOrder = await prisma.order.create({
      data: {
        storeId,
        orderNumber: `SO-LIVE-${suffix}`,
        customerName: "Paid Buyer",
        customerEmail: "paid@example.com",
        customerPhone: "9876543210",
        shippingAddress: { addressLine: "St", city: "Pune", pincode: "411001" },
        subtotalInPaise: 50000,
        totalInPaise: 50000,
        status: "PAID",
        items: {
          create: { productId, productNameSnapshot: "Limited Drop Sneaker", priceInPaiseSnapshot: 50000, quantity: 1 },
        },
      },
    });
    await prisma.$transaction((tx) =>
      reserveOrDeductStockTx(tx, {
        storeId,
        orderId: liveOrder.id,
        lines: [{ productId, quantity: 1 }],
        immediateDeduct: true,
      })
    );
    expect((await prisma.product.findUniqueOrThrow({ where: { id: productId } })).inventory).toBe(0);

    mockedSessionUser.id = userId;
    mockedSessionUser.email = `${suffix}@test.local`;
    await Promise.all([
      updateOrderStatusAction(storeId, liveOrder.id, "CANCELLED"),
      updateOrderStatusAction(storeId, liveOrder.id, "CANCELLED"),
    ]);

    // Must restock back to 1 cleanly (NOT 2!)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: productId } })).inventory).toBe(1);
  }, 25_000);
});
