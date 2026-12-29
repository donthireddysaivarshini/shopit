import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

let mockActorUserId = "";
let mockRole = "OWNER";

vi.mock("@/lib/dal", () => ({
  ForbiddenError: class ForbiddenError extends Error {},
  requireStorePermission: async (_storeId: string, permission: string) => {
    if (mockRole === "ORDER_STAFF" && permission === "ORDERS_CANCEL_REFUND") {
      throw new Error("Forbidden");
    }
    return { user: { id: mockActorUserId }, role: mockRole };
  },
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

import { createManualOrderAction, updateOrderStatusV2Action } from "@/lib/actions/order-actions";
import { GET as exportOrdersCsvGet } from "@/app/api/stores/[storeId]/orders/export/route";

describe("Phase 12 Orders v2 Transitions, Idempotent Restock, Manual Orders & CSV (Integration)", () => {
  const suffix = `p12_${Date.now()}`;
  let userId: string;
  let storeId: string;
  let productId: string;

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P12 Owner", passwordHash: "x" },
    });
    userId = user.id;
    mockActorUserId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `P12 Store ${suffix}`,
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
        name: "P12 Beans",
        slug: `p12-beans-${suffix}`,
        description: "Desc",
        priceInPaise: 30000,
        inventory: 10,
      },
    });
    productId = product.id;
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.activityLog.deleteMany({ where: { storeId } });
      await prisma.orderEvent.deleteMany({ where: { storeId } });
      await prisma.payment.deleteMany({ where: { storeId } });
      await prisma.order.deleteMany({ where: { storeId } });
      await prisma.stockReservation.deleteMany({ where: { storeId } });
      await prisma.customer.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("creates manual WhatsApp order, transitions status with tracking, and restocks once on cancel", async () => {
    const fd = new FormData();
    fd.set("productId", productId);
    fd.set("quantity", "3");
    fd.set("source", "WHATSAPP");
    fd.set("paymentMethod", "COD");
    fd.set("paymentStatus", "PAID");
    fd.set("customerName", "=FormulaName");
    fd.set("customerEmail", "wa@test.local");
    fd.set("customerPhone", "9876543210");
    fd.set("addressLine", "22 MG Road");
    fd.set("city", "Bengaluru");
    fd.set("state", "Karnataka");
    fd.set("pincode", "560001");

    const res = await createManualOrderAction(storeId, { error: null }, fd);
    expect(res).toBeUndefined();

    const prodAfterOrder = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    expect(prodAfterOrder.inventory).toBe(7);

    const order = await prisma.order.findFirstOrThrow({ where: { storeId } });
    expect(order.status).toBe("CONFIRMED");
    expect(order.source).toBe("WHATSAPP");

    // Transition CONFIRMED -> READY_TO_SHIP -> CANCELLED
    const shipStep = await updateOrderStatusV2Action(storeId, order.id, "READY_TO_SHIP", {
      courierName: "Delhivery",
      trackingNumber: "AWB999",
    });
    expect(shipStep.ok).toBe(true);

    // Invalid jump DELIVERED from READY_TO_SHIP rejected
    const badJump = await updateOrderStatusV2Action(storeId, order.id, "DELIVERED");
    expect(badJump.ok).toBe(false);

    // Restricted ORDER_STAFF cannot cancel
    mockRole = "ORDER_STAFF";
    await expect(updateOrderStatusV2Action(storeId, order.id, "CANCELLED")).rejects.toThrow(/Forbidden/);
    mockRole = "OWNER";

    const cancelRes = await updateOrderStatusV2Action(storeId, order.id, "CANCELLED");
    expect(cancelRes.ok).toBe(true);

    const prodAfterCancel = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    expect(prodAfterCancel.inventory).toBe(10);

    // CSV export escapes formula injection
    const csvRes = await exportOrdersCsvGet(
      new Request(`http://localhost:3000/api/stores/${storeId}/orders/export`),
      { params: Promise.resolve({ storeId }) }
    );
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain("'=FormulaName");
    expect(csvText).toContain("AWB999");
  });
});
