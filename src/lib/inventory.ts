import type { Prisma, StockMovementReason } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

/**
 * Inventory service (ADR-016). The only code that may change a stock number. Every change locks
 * the row and writes a StockMovement in the same transaction, so stock always equals its history.
 * Reservations are holds, not movements.
 */
/** The time to pay (PAYMENT_AND_ORDER_WORKFLOWS §8.4). */
export const STOCK_RESERVATION_TTL_MS = 30 * 60 * 1000;

type Tx = Prisma.TransactionClient;

export class OutOfStockError extends Error {
  constructor(message = "Some items in your cart are out of stock.") {
    super(message);
    this.name = "OutOfStockError";
  }
}

export type ReserveLineInput = {
  productId: string;
  variantId?: string | null;
  quantity: number;
};

type StockTarget = { storeId: string; productId: string; variantId?: string | null };

type LockedStock = {
  quantity: number;
  trackInventory: boolean;
  continueSellingOutOfStock: boolean;
  isActive: boolean;
};

/** Locks product, then variant: always in this order, so two transactions cannot wait for each other. */
async function lockStock(tx: Tx, target: StockTarget): Promise<LockedStock | null> {
  const [product] = await tx.$queryRaw<
    { inventory: number; trackInventory: boolean; continueSellingOutOfStock: boolean }[]
  >`SELECT inventory, "trackInventory", "continueSellingOutOfStock" FROM "Product"
    WHERE id = ${target.productId} AND "storeId" = ${target.storeId} FOR UPDATE`;
  if (!product) return null;
  if (!target.variantId) return { ...product, quantity: product.inventory, isActive: true };

  const [variant] = await tx.$queryRaw<{ inventory: number; isActive: boolean }[]>`
    SELECT inventory, "isActive" FROM "ProductVariant"
    WHERE id = ${target.variantId} AND "productId" = ${target.productId} FOR UPDATE`;
  return variant ? { ...product, quantity: variant.inventory, isActive: variant.isActive } : null;
}

export type StockChange = StockTarget & {
  delta: number;
  reason: StockMovementReason;
  reference?: { type: "ORDER" | "RETURN" | "CSV_IMPORT"; id: string };
  note?: string | null;
  actorUserId?: string | null;
};

/** Changes one stock number and writes its history. Returns the new balance; throws below zero. */
export async function moveStockTx(tx: Tx, change: StockChange, locked?: LockedStock): Promise<number> {
  const stock = locked ?? (await lockStock(tx, change));
  if (!stock) throw new OutOfStockError("Product no longer exists.");
  const balanceAfter = stock.quantity + change.delta;
  if (change.delta < 0 && balanceAfter < 0 && !stock.continueSellingOutOfStock) throw new OutOfStockError();
  if (change.delta === 0) return stock.quantity;

  if (change.variantId) {
    await tx.$executeRaw`UPDATE "ProductVariant" SET inventory = ${balanceAfter} WHERE id = ${change.variantId}`;
  } else {
    // Raw on purpose: "updatedAt" must not move, or every sale would look like an edit by a colleague.
    await tx.$executeRaw`UPDATE "Product" SET inventory = ${balanceAfter} WHERE id = ${change.productId}`;
  }
  await tx.stockMovement.create({
    data: {
      storeId: change.storeId,
      productId: change.productId,
      variantId: change.variantId ?? null,
      delta: change.delta,
      balanceAfter,
      reason: change.reason,
      referenceType: change.reference?.type ?? null,
      referenceId: change.reference?.id ?? null,
      note: change.note ?? null,
      actorUserId: change.actorUserId ?? null,
    },
  });
  return balanceAfter;
}

/** First history entry for products and variants that were just created with a stock number. */
export async function recordOpeningStockTx(tx: Tx, storeId: string, productIds: string[], actorUserId?: string | null): Promise<void> {
  const products = await tx.product.findMany({
    where: { id: { in: productIds }, storeId },
    select: {
      id: true,
      inventory: true,
      variants: { select: { id: true, inventory: true } },
      stockMovements: { distinct: ["variantId"], select: { variantId: true } },
    },
  });
  const rows = products.flatMap((product) => {
    const known = new Set(product.stockMovements.map((m) => m.variantId));
    return [{ variantId: null as string | null, inventory: product.inventory }, ...product.variants.map((v) => ({ variantId: v.id, inventory: v.inventory }))]
      .filter((entry) => entry.inventory !== 0 && !known.has(entry.variantId))
      .map((entry) => ({
        storeId,
        productId: product.id,
        variantId: entry.variantId,
        delta: entry.inventory,
        balanceAfter: entry.inventory,
        reason: "INITIAL" as const,
        actorUserId: actorUserId ?? null,
      }));
  });
  if (rows.length > 0) await tx.stockMovement.createMany({ data: rows });
}

const lineKey = (line: { productId: string; variantId?: string | null }) => `${line.productId}:${line.variantId ?? ""}`;

/** Fixed order, so orders that share several products never deadlock. */
const inLockOrder = <T extends { productId: string; variantId?: string | null }>(lines: T[]) =>
  [...lines].sort((a, b) => lineKey(a).localeCompare(lineKey(b)));

/**
 * Checkout: holds stock for an unpaid online order, or takes it at once (COD, zero total, manual).
 * Runs under row locks, so the last piece is sold once.
 */
export async function reserveOrDeductStockTx(
  tx: Tx,
  input: { storeId: string; orderId: string; lines: ReserveLineInput[]; immediateDeduct: boolean }
): Promise<void> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + STOCK_RESERVATION_TTL_MS);

  for (const line of inLockOrder(input.lines)) {
    const target = { storeId: input.storeId, productId: line.productId, variantId: line.variantId ?? null };
    const stock = await lockStock(tx, target);
    if (!stock) throw new OutOfStockError("Product no longer exists.");
    // Checked under the lock, so a variant removed during checkout cannot slip through.
    if (!stock.isActive) throw new OutOfStockError("Variant is no longer available.");

    if (stock.trackInventory && !stock.continueSellingOutOfStock) {
      const held = await tx.stockReservation.aggregate({
        _sum: { quantity: true },
        where: { ...target, status: "ACTIVE", expiresAt: { gt: now } },
      });
      if (stock.quantity - (held._sum.quantity ?? 0) < line.quantity) throw new OutOfStockError();
    }

    if (input.immediateDeduct && stock.trackInventory) {
      await moveStockTx(
        tx,
        { ...target, delta: -line.quantity, reason: "ORDER_COMMITTED", reference: { type: "ORDER", id: input.orderId } },
        stock
      );
    }
    await tx.stockReservation.create({
      data: {
        ...target,
        orderId: input.orderId,
        quantity: line.quantity,
        status: input.immediateDeduct ? "CONVERTED" : "ACTIVE",
        expiresAt,
      },
    });
  }
}

export type StockShortfall = { productId: string; variantId: string | null; quantity: number };

/**
 * Payment confirmed: turns the order's holds into real deductions. A hold that had already expired
 * is tried again. Lines that cannot be served are returned and written to the order's timeline;
 * they are never passed over silently (PO-STK-02).
 */
export async function convertReservationsAndDeductStockTx(tx: Tx, orderId: string): Promise<StockShortfall[]> {
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { storeId: true, items: true } });
  if (!order) return [];
  // Orders from before holds existed: treat every line as a hold that has expired.
  if ((await tx.stockReservation.count({ where: { orderId } })) === 0) {
    await tx.stockReservation.createMany({
      data: order.items.flatMap((item) =>
        item.productId
          ? [{ storeId: order.storeId, orderId, productId: item.productId, variantId: item.variantId, quantity: item.quantity, status: "RELEASED", expiresAt: new Date() }]
          : []
      ),
    });
  }
  const holds = await tx.stockReservation.findMany({ where: { orderId, status: { in: ["ACTIVE", "RELEASED"] } } });
  const shortfall: StockShortfall[] = [];

  for (const hold of inLockOrder(holds)) {
    const claimed = await tx.stockReservation.updateMany({
      where: { id: hold.id, status: hold.status },
      data: { status: "CONVERTED" },
    });
    if (claimed.count === 0) continue;

    const target = { storeId: order.storeId, productId: hold.productId, variantId: hold.variantId };
    const stock = await lockStock(tx, target);
    if (stock && !stock.trackInventory) continue;
    if (!stock || (stock.quantity < hold.quantity && !stock.continueSellingOutOfStock)) {
      await tx.stockReservation.update({ where: { id: hold.id }, data: { status: "RELEASED" } });
      shortfall.push({ productId: hold.productId, variantId: hold.variantId, quantity: hold.quantity });
      continue;
    }
    await moveStockTx(
      tx,
      { ...target, delta: -hold.quantity, reason: "ORDER_COMMITTED", reference: { type: "ORDER", id: orderId } },
      stock
    );
  }

  if (shortfall.length > 0) {
    await tx.orderEvent.create({
      data: {
        orderId,
        storeId: order.storeId,
        type: "STOCK_SHORTFALL",
        message: "Paid, but not enough stock for every item. Restock or refund before shipping.",
        metadata: { lines: shortfall },
      },
    });
  }
  return shortfall;
}

export async function releaseOrderReservationsTx(tx: Tx, orderId: string): Promise<void> {
  await tx.stockReservation.updateMany({ where: { orderId, status: "ACTIVE" }, data: { status: "RELEASED" } });
}

/**
 * Order cancelled or goods received back. What was only held is released; what was really taken
 * goes back into stock, once (PO-STK-01). The state of the hold decides, never the order status.
 */
export async function returnOrderStockTx(
  tx: Tx,
  input: { orderId: string; reason: "ORDER_CANCELLED" | "RETURN_RESTOCKED" | "RTO_RESTOCKED"; actorUserId?: string | null }
): Promise<{ restockedUnits: number }> {
  await releaseOrderReservationsTx(tx, input.orderId);
  const taken = await tx.stockReservation.findMany({ where: { orderId: input.orderId, status: "CONVERTED" } });
  let restockedUnits = 0;

  for (const line of inLockOrder(taken)) {
    const claimed = await tx.stockReservation.updateMany({
      where: { id: line.id, status: "CONVERTED" },
      data: { status: "RESTOCKED" },
    });
    if (claimed.count === 0) continue;
    const target = { storeId: line.storeId, productId: line.productId, variantId: line.variantId };
    const stock = await lockStock(tx, target);
    if (!stock || !stock.trackInventory) continue;
    await moveStockTx(
      tx,
      {
        ...target,
        delta: line.quantity,
        reason: input.reason,
        reference: { type: "ORDER", id: input.orderId },
        actorUserId: input.actorUserId,
      },
      stock
    );
    restockedUnits += line.quantity;
  }
  return { restockedUnits };
}

/** Runs every 5 minutes in the worker (AC-INV-03). */
export async function releaseExpiredStockReservations(now = new Date()): Promise<number> {
  const res = await prisma.stockReservation.updateMany({
    where: { status: "ACTIVE", expiresAt: { lte: now } },
    data: { status: "RELEASED" },
  });
  return res.count;
}

/** Products whose stock does not equal the sum of their history. Must always be empty (AC-INV-02). */
export async function findStockDrift(storeId?: string): Promise<{ productId: string; variantId: string | null; stock: number; ledger: number }[]> {
  const store = storeId ?? null;
  return prisma.$queryRaw`
    SELECT * FROM (
      SELECT p.id AS "productId", NULL::text AS "variantId", p.inventory AS stock,
        COALESCE((SELECT SUM(m.delta) FROM "StockMovement" m WHERE m."productId" = p.id AND m."variantId" IS NULL), 0)::int AS ledger
      FROM "Product" p WHERE ${store}::text IS NULL OR p."storeId" = ${store}
      UNION ALL
      SELECT v."productId", v.id, v.inventory,
        COALESCE((SELECT SUM(m.delta) FROM "StockMovement" m WHERE m."variantId" = v.id), 0)::int
      FROM "ProductVariant" v JOIN "Product" p ON p.id = v."productId" WHERE ${store}::text IS NULL OR p."storeId" = ${store}
    ) t WHERE stock <> ledger`;
}
