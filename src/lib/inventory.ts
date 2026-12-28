import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

export const STOCK_RESERVATION_TTL_MS = 10 * 60 * 1000;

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

/**
 * Serializes concurrent checkouts per product/variant row with SELECT ... FOR UPDATE
 * in PostgreSQL, subtracts unexpired ACTIVE StockReservations, and either reserves stock
 * for 10 minutes (prepaid pending) or deducts physical inventory immediately (zero-total order).
 */
export async function reserveOrDeductStockTx(
  tx: Prisma.TransactionClient,
  input: {
    storeId: string;
    orderId: string;
    lines: ReserveLineInput[];
    immediateDeduct: boolean;
  }
): Promise<void> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + STOCK_RESERVATION_TTL_MS);

  // Deterministic ordering prevents deadlocks when concurrent multi-item checkouts overlap
  const sortedLines = [...input.lines].sort((a, b) => {
    const keyA = `${a.productId}:${a.variantId ?? ""}`;
    const keyB = `${b.productId}:${b.variantId ?? ""}`;
    return keyA.localeCompare(keyB);
  });

  for (const line of sortedLines) {
    const productRows = await tx.$queryRaw<
      { id: string; inventory: number; trackInventory: boolean; continueSellingOutOfStock: boolean }[]
    >`SELECT id, inventory, "trackInventory", "continueSellingOutOfStock" FROM "Product" WHERE id = ${line.productId} AND "storeId" = ${input.storeId} FOR UPDATE`;

    const prod = productRows[0];
    if (!prod) {
      throw new OutOfStockError("Product no longer exists.");
    }

    let physicalStock = prod.inventory;
    if (line.variantId) {
      // Checked under the row lock, so a variant removed during checkout cannot slip through.
      const variantRows = await tx.$queryRaw<{ id: string; inventory: number }[]>`
        SELECT id, inventory FROM "ProductVariant"
        WHERE id = ${line.variantId} AND "productId" = ${line.productId} AND "isActive" = true
        FOR UPDATE
      `;
      if (!variantRows[0]) {
        throw new OutOfStockError("Variant is no longer available.");
      }
      physicalStock = variantRows[0].inventory;
    }

    if (prod.trackInventory && !prod.continueSellingOutOfStock) {
      const activeAgg = await tx.stockReservation.aggregate({
        _sum: { quantity: true },
        where: {
          storeId: input.storeId,
          productId: line.productId,
          variantId: line.variantId ?? null,
          status: "ACTIVE",
          expiresAt: { gt: now },
        },
      });
      const reservedQty = activeAgg._sum.quantity ?? 0;
      const available = physicalStock - reservedQty;
      if (available < line.quantity) {
        throw new OutOfStockError();
      }
    }

    if (input.immediateDeduct) {
      if (prod.trackInventory) {
        if (line.variantId) {
          await tx.productVariant.update({
            where: { id: line.variantId },
            data: { inventory: { decrement: line.quantity } },
          });
        } else {
          await tx.product.update({
            where: { id: line.productId },
            data: { inventory: { decrement: line.quantity } },
          });
        }
      }
      await tx.stockReservation.create({
        data: {
          storeId: input.storeId,
          orderId: input.orderId,
          productId: line.productId,
          variantId: line.variantId ?? null,
          quantity: line.quantity,
          status: "CONVERTED",
          expiresAt,
        },
      });
    } else {
      await tx.stockReservation.create({
        data: {
          storeId: input.storeId,
          orderId: input.orderId,
          productId: line.productId,
          variantId: line.variantId ?? null,
          quantity: line.quantity,
          status: "ACTIVE",
          expiresAt,
        },
      });
    }
  }
}

export async function convertReservationsAndDeductStockTx(
  tx: Prisma.TransactionClient,
  orderId: string
): Promise<void> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) return;

  for (const item of order.items) {
    if (!item.productId) continue;
    const prod = await tx.product.findUnique({
      where: { id: item.productId },
      select: { trackInventory: true, continueSellingOutOfStock: true },
    });
    if (!prod || !prod.trackInventory) continue;

    if (item.variantId) {
      if (prod.continueSellingOutOfStock) {
        await tx.productVariant.update({
          where: { id: item.variantId },
          data: { inventory: { decrement: item.quantity } },
        });
      } else {
        await tx.productVariant.updateMany({
          where: { id: item.variantId, inventory: { gte: item.quantity } },
          data: { inventory: { decrement: item.quantity } },
        });
      }
    } else if (prod.continueSellingOutOfStock) {
      await tx.product.update({
        where: { id: item.productId },
        data: { inventory: { decrement: item.quantity } },
      });
    } else {
      await tx.product.updateMany({
        where: { id: item.productId, inventory: { gte: item.quantity } },
        data: { inventory: { decrement: item.quantity } },
      });
    }
  }

  await tx.stockReservation.updateMany({
    where: { orderId, status: "ACTIVE" },
    data: { status: "CONVERTED" },
  });
}

export async function releaseOrderReservationsTx(
  tx: Prisma.TransactionClient,
  orderId: string
): Promise<void> {
  await tx.stockReservation.updateMany({
    where: { orderId, status: "ACTIVE" },
    data: { status: "RELEASED" },
  });
}

export async function restockCancelledOrderTx(
  tx: Prisma.TransactionClient,
  orderId: string
): Promise<void> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) return;

  for (const item of order.items) {
    if (!item.productId) continue;
    const prod = await tx.product.findUnique({
      where: { id: item.productId },
      select: { trackInventory: true },
    });
    if (!prod || !prod.trackInventory) continue;

    if (item.variantId) {
      await tx.productVariant.update({
        where: { id: item.variantId },
        data: { inventory: { increment: item.quantity } },
      });
    } else {
      await tx.product.update({
        where: { id: item.productId },
        data: { inventory: { increment: item.quantity } },
      });
    }
  }
}

/** Sweeps expired ACTIVE reservations -> RELEASED (idempotent cron/worker task). */
export async function releaseExpiredStockReservations(): Promise<number> {
  const res = await prisma.stockReservation.updateMany({
    where: { status: "ACTIVE", expiresAt: { lte: new Date() } },
    data: { status: "RELEASED" },
  });
  return res.count;
}
