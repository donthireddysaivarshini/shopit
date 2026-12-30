import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 3, ADR-016: AC-INV-01 to AC-INV-04 and PO-STK-01 to PO-STK-04. */
const session = vi.hoisted(() => ({ id: "", email: "", name: "O", sessionVersion: 1 }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { adjustStockAction } from "@/lib/actions/inventory-actions";
import { cancelOrderAction } from "@/lib/actions/order-actions";
import { createProductAction, updateProductAction } from "@/lib/actions/product-actions";
import { runProductImport } from "@/lib/catalog/product-import";
import {
  convertReservationsAndDeductStockTx,
  findStockDrift,
  moveStockTx,
  OutOfStockError,
  releaseExpiredStockReservations,
  reserveOrDeductStockTx,
  returnOrderStockTx,
} from "@/lib/inventory";

const form = (entries: Record<string, string>) => {
  const fd = new FormData();
  Object.entries(entries).forEach(([k, v]) => fd.set(k, v));
  return fd;
};

describe("Stock ledger", () => {
  let fx: TwoStoreFixture;
  let storeId: string;
  let n = 0;

  const makeProduct = async (stock: number, data = {}) => {
    const slug = `p-${++n}`;
    session.id = fx.storeA.ownerId;
    await createProductAction(storeId, { error: null }, form({ name: slug, description: "d", priceRupees: "100", inventory: String(stock) })).catch(
      (e: Error) => e
    );
    const product = await prisma.product.findUniqueOrThrow({ where: { storeId_slug: { storeId, slug } } });
    return Object.keys(data).length ? prisma.product.update({ where: { id: product.id }, data }) : product;
  };
  const stockOf = async (id: string) => (await prisma.product.findUniqueOrThrow({ where: { id } })).inventory;
  const makeOrder = async (productId: string, quantity: number, status: "PENDING_PAYMENT" | "CONFIRMED" = "PENDING_PAYMENT") => {
    const order = await prisma.order.create({
      data: {
        storeId, status, orderNumber: `L-${Date.now()}-${++n}`, customerName: "A", customerEmail: "a@example.com", customerPhone: "9800000000",
        shippingAddress: {}, subtotalInPaise: 100, totalInPaise: 100,
        items: { create: { productId, productNameSnapshot: "P", priceInPaiseSnapshot: 100, quantity } },
      },
    });
    await prisma.$transaction((tx) =>
      reserveOrDeductStockTx(tx, { storeId, orderId: order.id, lines: [{ productId, quantity }], immediateDeduct: status === "CONFIRMED" })
    );
    return order;
  };

  beforeAll(async () => {
    fx = await createTwoStoreFixture("led");
    storeId = fx.storeA.id;
    const growth = await prisma.plan.findUniqueOrThrow({ where: { key: "growth" } });
    await prisma.subscription.create({ data: { storeId, planId: growth.id, status: "ACTIVE" } });
  });
  beforeEach(() => {
    session.id = fx.storeA.ownerId;
  });
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { storeId } });
    await prisma.subscription.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  it("the seeded and migrated data has a complete history", async () => {
    const demo = await prisma.store.findUniqueOrThrow({ where: { subdomain: "demo" } });
    expect(await findStockDrift(demo.id)).toEqual([]);
  });

  it("cancelling an unpaid order only releases the hold: no stock appears from nowhere (B-12)", async () => {
    const p = await makeProduct(5);
    const order = await makeOrder(p.id, 2);
    expect(await stockOf(p.id)).toBe(5);
    expect((await cancelOrderAction(storeId, order.id, { reason: "Test", restock: true, refund: "NONE" })).ok).toBe(true);
    expect(await stockOf(p.id)).toBe(5);
    expect(await prisma.orderEvent.count({ where: { orderId: order.id, type: "INVENTORY_RESTOCKED" } })).toBe(0);
  });

  it("cancelling a confirmed order returns its stock exactly once", async () => {
    const p = await makeProduct(5);
    const order = await makeOrder(p.id, 2, "CONFIRMED");
    expect(await stockOf(p.id)).toBe(3);
    const back = () => prisma.$transaction((tx) => returnOrderStockTx(tx, { orderId: order.id, reason: "ORDER_CANCELLED" }));
    const results = await Promise.all([back(), back(), back()]);
    expect(results.reduce((sum, r) => sum + r.restockedUnits, 0)).toBe(2);
    expect(await stockOf(p.id)).toBe(5);
  });

  it("a payment after the hold expired still takes stock, and a shortage is written down, not ignored (B-27)", async () => {
    const p = await makeProduct(2);
    const [first, second] = [await makeOrder(p.id, 2), null];
    void second;
    await prisma.stockReservation.updateMany({ where: { orderId: first.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await releaseExpiredStockReservations()).toBeGreaterThanOrEqual(1);
    const other = await makeOrder(p.id, 1, "CONFIRMED");
    void other;

    const shortfall = await prisma.$transaction((tx) => convertReservationsAndDeductStockTx(tx, first.id));
    expect(shortfall).toEqual([{ productId: p.id, variantId: null, quantity: 2 }]);
    expect(await stockOf(p.id)).toBe(1);
    expect(await prisma.orderEvent.count({ where: { orderId: first.id, type: "STOCK_SHORTFALL" } })).toBe(1);

    // After restocking, trying again serves the order once.
    await adjustStockAction(storeId, { error: null }, form({ productId: p.id, delta: "5", reason: "MANUAL_ADJUSTMENT" }));
    expect(await prisma.$transaction((tx) => convertReservationsAndDeductStockTx(tx, first.id))).toEqual([]);
    expect(await prisma.$transaction((tx) => convertReservationsAndDeductStockTx(tx, first.id))).toEqual([]);
    expect(await stockOf(p.id)).toBe(4);
  });

  it("an adjustment keeps amount, reason and person, and cannot go below zero", async () => {
    const p = await makeProduct(3);
    const adjust = (over: Record<string, string>) =>
      adjustStockAction(storeId, { error: null }, form({ productId: p.id, delta: "-2", reason: "DAMAGE", note: "Torn", ...over }));
    expect(await adjust({})).toEqual({ error: null, balanceAfter: 1 });
    expect((await adjust({})).error).toMatch(/below zero/);
    expect((await adjust({ delta: "0" })).error).toBeTruthy();
    expect((await adjust({ delta: "1.5" })).error).toMatch(/whole/);
    const last = await prisma.stockMovement.findFirstOrThrow({ where: { productId: p.id, reason: "DAMAGE" } });
    expect(last).toMatchObject({ delta: -2, balanceAfter: 1, note: "Torn", actorUserId: fx.storeA.ownerId });

    session.id = fx.storeB.ownerId;
    await expect(adjust({ delta: "5" })).rejects.toThrow("NEXT_NOT_FOUND");
    const inB = await adjustStockAction(fx.storeB.id, { error: null }, form({ productId: p.id, delta: "5", reason: "CORRECTION" }));
    expect(inB.error).toMatch(/not found/);
  });

  it("saving a product does not touch stock that changed in the meantime", async () => {
    const p = await makeProduct(10);
    await makeOrder(p.id, 4, "CONFIRMED");
    await updateProductAction(storeId, p.id, { error: null }, form({ name: p.name, description: "new", priceRupees: "100", inventory: "10", isActive: "on" })).catch((e: Error) => e);
    const after = await prisma.product.findUniqueOrThrow({ where: { id: p.id } });
    expect(after).toMatchObject({ inventory: 6, description: "new" });
  });

  it("a CSV import writes the difference as history", async () => {
    const p = await makeProduct(10);
    const csv = `name,description,priceRupees,inventory\n${p.name},d,100,4`;
    const job = await prisma.csvImportJob.create({ data: { storeId, status: "PROCESSING", source: csv } });
    await runProductImport(job.id);
    expect(await stockOf(p.id)).toBe(4);
    expect(await prisma.stockMovement.findFirst({ where: { productId: p.id, reason: "IMPORT" } })).toMatchObject({ delta: -6, balanceAfter: 4 });
  });

  it("parallel sales of the last pieces never go below zero", async () => {
    const p = await makeProduct(3);
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => makeOrder(p.id, 1, "CONFIRMED")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(results.filter((r) => r.status === "rejected" && r.reason instanceof OutOfStockError)).toHaveLength(5);
    expect(await stockOf(p.id)).toBe(0);
  });

  it("after 120 random operations in parallel, stock equals the sum of its history (AC-INV-02)", async () => {
    const products = await Promise.all([makeProduct(20), makeProduct(20), makeProduct(20)]);
    const orders: string[] = [];
    let seed = 7;
    const random = (max: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % max;
    const step = async () => {
      const p = products[random(3)];
      const kind = random(5);
      if (kind === 0) orders.push((await makeOrder(p.id, 1 + random(3), "CONFIRMED")).id);
      else if (kind === 1) orders.push((await makeOrder(p.id, 1 + random(3))).id);
      else if (kind === 2 && orders.length) await prisma.$transaction((tx) => convertReservationsAndDeductStockTx(tx, orders[random(orders.length)]));
      else if (kind === 3 && orders.length) await prisma.$transaction((tx) => returnOrderStockTx(tx, { orderId: orders[random(orders.length)], reason: "RETURN_RESTOCKED" }));
      else await prisma.$transaction((tx) => moveStockTx(tx, { storeId, productId: p.id, delta: random(9) - 4, reason: "CORRECTION" }));
    };
    for (let i = 0; i < 20; i++) {
      const batch = await Promise.allSettled(Array.from({ length: 6 }, step));
      for (const r of batch) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(OutOfStockError);
    }
    expect(await findStockDrift(storeId)).toEqual([]);
    for (const p of products) expect(await stockOf(p.id)).toBeGreaterThanOrEqual(0);
  }, 60_000);
});
