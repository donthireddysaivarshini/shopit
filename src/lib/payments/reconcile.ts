import { prisma } from "@/lib/db";
import { releaseDiscountTx } from "@/lib/discounts/redemptions";
import { releaseOrderReservationsTx } from "@/lib/inventory";
import { refreshPaymentStatusTx } from "@/lib/orders/payment-status";
import { checkPayment, ONLINE_PROVIDERS } from "@/lib/payments/attempts";
import { checkRefund } from "@/lib/payments/refunds";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** How long an order waits for a provider that does not answer, after the time to pay is over (§8.4). */
const GIVE_UP_AFTER = DAY;

/**
 * Every 5 minutes: payments nobody told us about (AC-PAY-02). An order fails only after its time is
 * over AND the provider said that nothing was paid.
 */
export async function settlePendingOrders(now = new Date()): Promise<{ checked: number; closed: number }> {
  const orders = await prisma.order.findMany({
    where: { status: "PENDING_PAYMENT", paymentMethod: { in: [...ONLINE_PROVIDERS] }, placedAt: { lt: new Date(now.getTime() - 15 * MINUTE) } },
    orderBy: { placedAt: "asc" }, take: 200,
    select: { id: true, storeId: true, placedAt: true, payments: { where: { status: { in: ["INITIATED", "PENDING", "FAILED"] } }, select: { id: true, providerOrderId: true, provider: true } } },
  });
  let [checked, closed] = [0, 0];
  for (const order of orders) {
    try {
      let unknown = false;
      for (const payment of order.payments) {
        if (!payment.providerOrderId) continue; // never opened at the provider
        checked += 1;
        if ((await checkPayment(payment.id, "CHECK")) === null) unknown = true;
      }
      const hold = await prisma.stockReservation.aggregate({ _max: { expiresAt: true }, where: { orderId: order.id } });
      const end = hold._max.expiresAt ?? new Date(order.placedAt.getTime() + 30 * MINUTE);
      if (now < end || (unknown && now.getTime() - end.getTime() < GIVE_UP_AFTER)) continue;
      if (await closeUnpaidOrder(order.id, order.storeId)) closed += 1;
    } catch (err) {
      console.error(`[payments] order ${order.id}:`, err instanceof Error ? err.message : "unknown error");
    }
  }
  return { checked, closed };
}

async function closeUnpaidOrder(orderId: string, storeId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.order.updateMany({ where: { id: orderId, storeId, status: "PENDING_PAYMENT" }, data: { status: "FAILED" } });
    if (count === 0) return false;
    await tx.payment.updateMany({ where: { orderId, status: { in: ["INITIATED", "PENDING"] } }, data: { status: "FAILED", failureCode: "EXPIRED" } });
    await releaseOrderReservationsTx(tx, orderId);
    await releaseDiscountTx(tx, orderId);
    await tx.orderEvent.create({ data: { orderId, storeId, type: "STATUS_CHANGED", fromStatus: "PENDING_PAYMENT", toStatus: "FAILED", message: "Not paid in time. The items are for sale again." } });
    await refreshPaymentStatusTx(tx, orderId);
    return true;
  });
}

/** Once a day: a bank may confirm a payment days later (§8.3). */
export async function findLatePayments(now = new Date()): Promise<number> {
  const payments = await prisma.payment.findMany({
    where: { status: "FAILED", provider: { in: [...ONLINE_PROVIDERS] }, providerOrderId: { not: null }, createdAt: { gt: new Date(now.getTime() - 3 * DAY) }, order: { status: { in: ["FAILED", "CANCELLED"] } } },
    take: 1000, select: { id: true },
  });
  for (const { id } of payments) await checkPayment(id, "CHECK");
  return payments.length;
}

/** Every hour: refunds the provider is still working on. After the first day only once a day, for 14 days. */
export async function settlePendingRefunds(now = new Date()): Promise<number> {
  const refunds = await prisma.refund.findMany({ where: { status: "PENDING", method: "GATEWAY", createdAt: { gt: new Date(now.getTime() - 14 * DAY) } }, take: 500, select: { id: true, createdAt: true } });
  const due = refunds.filter((r) => now.getTime() - r.createdAt.getTime() < DAY || now.getUTCHours() === 3);
  for (const { id } of due) await checkRefund(id);
  return due.length;
}
