import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { reserveOrDeductStockTx } from "@/lib/inventory";
import { visitStore } from "../lib/request-context";

let mockActorUserId = "";
vi.mock("@/lib/dal", () => ({
  ForbiddenError: class ForbiddenError extends Error {},
  requireStorePermission: async () => ({ user: { id: mockActorUserId }, role: "OWNER" }),
}));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));

import {
  createOrderShipmentAction,
  markCodRemittedAction,
  requestOrderReturnAction,
  updateReturnRequestAction,
} from "@/lib/actions/shipping-actions";
import { markCodCollectedAction, processOrderRefundAction } from "@/lib/actions/integration-actions";
import { POST as shippingWebhookPost } from "@/app/api/webhooks/shipping/[provider]/[storeId]/route";

describe("Phase 13 Shipping, Courier Webhook, Returns & COD Remittance (Integration)", () => {
  const suffix = `p13_${Date.now()}`;
  let userId: string;
  let storeId: string;
  let productId: string;
  let orderId: string;
  let orderNumber: string;

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P13 Owner", passwordHash: "x" },
    });
    userId = user.id;
    mockActorUserId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `P13 Store ${suffix}`,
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
        name: "P13 Product",
        slug: `p13-prod-${suffix}`,
        description: "Desc",
        priceInPaise: 50000,
        inventory: 5,
      },
    });
    productId = product.id;

    orderNumber = `SO-${suffix}`;
    const order = await prisma.order.create({
      data: {
        storeId,
        orderNumber,
        status: "CONFIRMED",
        paymentMethod: "COD",
        paymentStatus: "PENDING",
        customerName: "P13 Buyer",
        customerEmail: "p13@test.local",
        customerPhone: "9876543210",
        shippingAddress: { addressLine: "1 MG Rd", city: "Bengaluru", pincode: "560001" },
        subtotalInPaise: 50000,
        totalInPaise: 50000,
        payments: { create: { storeId, purpose: "STOREFRONT_ORDER", provider: "COD", status: "PENDING", amountInPaise: 50000, merchantTransactionId: `cod_${suffix}` } },
        items: {
          create: { productId, productNameSnapshot: "P13 Product", priceInPaiseSnapshot: 50000, quantity: 1 },
        },
      },
    });
    orderId = order.id;
    // The order took its piece from stock, as checkout does; the return must bring exactly that back.
    await prisma.$transaction((tx) =>
      reserveOrDeductStockTx(tx, { storeId, orderId, lines: [{ productId, quantity: 1 }], immediateDeduct: true })
    );
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.activityLog.deleteMany({ where: { storeId } });
      await prisma.webhookEventLog.deleteMany({ where: { storeId } });
      await prisma.returnRequest.deleteMany({ where: { storeId } });
      await prisma.shipment.deleteMany({ where: { storeId } });
      await prisma.orderEvent.deleteMany({ where: { storeId } });
      await prisma.order.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("creates 1-click shipment -> processes DELIVERED webhook -> marks COD remitted -> handles return & restock", async () => {
    const shipRes = await createOrderShipmentAction(storeId, orderId, "MOCK");
    expect(shipRes.ok).toBe(true);
    expect(shipRes.awbNumber).toBeTruthy();

    const shipment = await prisma.shipment.findFirstOrThrow({ where: { orderId } });
    expect(shipment.codAmountInPaise).toBe(50000);

    // Unauthenticated shipping webhook is disabled (410) until Phase 11
    const whRes = await shippingWebhookPost(
      new Request(`http://localhost:3000/api/webhooks/shipping/mock/${storeId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ awbNumber: shipment.awbNumber, status: "DELIVERED", location: "Bengaluru" }),
      }),
      { params: Promise.resolve({ provider: "mock", storeId }) }
    );
    expect(whRes.status).toBe(410);

    // Simulate delivered state directly until Phase 11 authenticated webhook/polling
    await prisma.shipment.update({ where: { id: shipment.id }, data: { status: "DELIVERED" } });
    await prisma.order.update({ where: { id: orderId }, data: { status: "DELIVERED" } });

    // Mark COD remitted
    const remRes = await markCodRemittedAction(storeId, shipment.id, "UTR123456");
    expect(remRes.ok).toBe(true);

    // Shopper requests return -> merchant approves -> schedules reverse pickup -> refunds/restocks
    visitStore(suffix);
    const retReq = await requestOrderReturnAction(suffix, orderNumber, "9876543210", "Damaged item");
    expect(retReq.ok).toBe(true);
    if (!retReq.returnId) return;

    expect((await updateReturnRequestAction(storeId, retReq.returnId, "APPROVED")).ok).toBe(true);
    expect((await updateReturnRequestAction(storeId, retReq.returnId, "PICKUP_SCHEDULED")).ok).toBe(true);
    // Cash: nothing is "refunded" before the money went back and its reference was written down.
    expect(await updateReturnRequestAction(storeId, retReq.returnId, "REFUNDED")).toMatchObject({ ok: false, error: expect.stringContaining("reference") });
    expect((await markCodCollectedAction(storeId, orderId)).ok).toBe(true);
    expect(await processOrderRefundAction(storeId, orderId, { amountInPaise: 50000, reason: "Returned", method: "MANUAL", manualReference: "UTR998877", key: randomUUID() })).toMatchObject({ ok: true, status: "PROCESSED" });
    expect((await updateReturnRequestAction(storeId, retReq.returnId, "REFUNDED")).ok).toBe(true);

    const prod = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    expect(prod.inventory).toBe(5);
  }, 35_000);
});
