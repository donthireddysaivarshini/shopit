import { prisma } from "@/lib/db";
import { releaseDiscountTx } from "@/lib/discounts/redemptions";
import { ONLINE_PROVIDERS } from "@/lib/payments/attempts";
import { releaseExpiredStockReservations } from "@/lib/inventory";

/**
 * Every 5 minutes in the worker: the time to pay is over. Stock and coupon uses are free again; the
 * order itself waits until the provider has said that nothing was paid (§8.4).
 */
export async function releaseAbandonedCheckouts(now = new Date()): Promise<{ holds: number; coupons: number }> {
  const holds = await releaseExpiredStockReservations(now);
  const orders = await prisma.order.findMany({
    where: { status: "PENDING_PAYMENT", discountRedemption: { isNot: null }, paymentMethod: { in: [...ONLINE_PROVIDERS] } },
    select: { id: true }, take: 500,
  });
  let coupons = 0;
  for (const { id } of orders) {
    coupons += await prisma.$transaction(async (tx) => {
      // Locked against a payment that is confirmed at this moment.
      const [order] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text FROM "Order" WHERE id = ${id} FOR UPDATE`;
      if (order?.status !== "PENDING_PAYMENT" || (await tx.stockReservation.count({ where: { orderId: id, status: { not: "RELEASED" } } })) > 0) return 0;
      await releaseDiscountTx(tx, id);
      return 1;
    });
  }
  return { holds, coupons };
}
