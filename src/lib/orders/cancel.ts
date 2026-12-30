import { prisma } from "@/lib/db";
import { releaseDiscountTx } from "@/lib/discounts/redemptions";
import { bookRefundTx } from "@/lib/gst/invoices";
import { releaseOrderReservationsTx, returnOrderStockTx } from "@/lib/inventory";
import { refreshPaymentStatusTx } from "@/lib/orders/payment-status";
import { addOrderEventTx, lockOrderTx, ORDER_TX, OrderError, refreshFulfillmentTx, setOrderStatusTx, type Actor } from "@/lib/orders/service";
import { isLiveShipment, NOT_PICKED_UP } from "@/lib/orders/states";
import { cancelWithCourier } from "@/lib/orders/shipments";
import { isOnline } from "@/lib/payments/attempts";
import { RefundError, refundablePayments, refundOrder } from "@/lib/payments/refunds";

const LEFT_THE_SHOP = "This order has already shipped and can't be cancelled. A return is possible after delivery.";

export type CancelResult = { money: "NONE" | "REFUNDED" | "WAITING" | "OPEN" };

/**
 * One way to cancel for staff, shoppers and the system (§6 i, AC-ORD-03). Stock follows the holds,
 * the coupon is free again, and money goes back through the provider when it came from there.
 */
export async function cancelOrder(input: { storeId: string; orderId: string; actor: Actor; reason: string; restock: boolean; refund: "NONE" | "FULL" }): Promise<CancelResult> {
  const { storeId, orderId, actor, reason } = input;
  const byShopper = actor.type === "CUSTOMER";
  const parcels = await prisma.shipment.findMany({ where: { orderId, storeId } });
  const live = parcels.filter(isLiveShipment);
  const back = live.length > 0 && live.every((s) => ["RTO_DELIVERED", "LOST"].includes(s.status));
  if (!back && live.some((s) => !NOT_PICKED_UP.includes(s.status))) throw new OrderError(LEFT_THE_SHOP);
  if (live.some((s) => s.status === "PENDING")) throw new OrderError("A parcel of this order is being booked. Please try again in a few minutes.");
  if (byShopper && live.some((s) => s.status !== "PENDING")) throw new OrderError("Your order is packed already. Please contact the store.");
  if (!back) for (const parcel of live) await cancelWithCourier(parcel);

  await prisma.$transaction(async (tx) => {
    const order = await lockOrderTx(tx, storeId, orderId);
    // Look again: a parcel may have been booked or collected since.
    const now = (await tx.shipment.findMany({ where: { orderId } })).filter(isLiveShipment);
    if (now.length !== live.length || (!back && now.some((s) => !NOT_PICKED_UP.includes(s.status)))) throw new OrderError("The parcels of this order changed just now. Please reload the page.");
    if (order.status === "SHIPPED" && !back) throw new OrderError(LEFT_THE_SHOP);
    if (!back && now.length > 0) await tx.shipment.updateMany({ where: { id: { in: now.map((s) => s.id) } }, data: { status: "CANCELLED" } });
    await setOrderStatusTx(tx, order, "CANCELLED", { actor, type: "CANCELLED", message: `Order cancelled. Reason: ${reason}`, data: { cancelledAt: new Date(), cancelReason: reason, cancelledBy: byShopper ? "CUSTOMER" : actor.type === "STAFF" ? "STAFF" : "SYSTEM" } });
    if (input.restock) {
      const { restockedUnits } = await returnOrderStockTx(tx, { orderId, reason: back ? "RTO_RESTOCKED" : "ORDER_CANCELLED", actorUserId: actor.userId });
      if (restockedUnits > 0) await addOrderEventTx(tx, order, { type: "INVENTORY_RESTOCKED", message: `${restockedUnits} piece(s) back in stock.`, actor });
    } else await releaseOrderReservationsTx(tx, orderId);
    await releaseDiscountTx(tx, orderId);
    await refreshFulfillmentTx(tx, orderId, actor);
    await refreshPaymentStatusTx(tx, orderId);
    // An invoiced order nobody paid: the credit note takes the invoice back without a refund (§10.5).
    const paid = await tx.payment.count({ where: { orderId, status: "SUCCESS", isSurplus: false } });
    const invoice = await tx.invoice.findUnique({ where: { orderId }, select: { totalInPaise: true } });
    if (invoice && paid === 0) await bookRefundTx(tx, { storeId, orderId, refundId: null, amountInPaise: invoice.totalInPaise, reason: "Order cancelled", actor });
  }, ORDER_TX);

  const payments = await refundablePayments(prisma, storeId, orderId);
  if (payments.length === 0) return { money: "NONE" };
  if (input.refund === "NONE") return { money: "OPEN" };
  let money: CancelResult["money"] = "REFUNDED";
  for (const payment of payments) {
    if (!isOnline(payment.provider ?? "")) {
      money = "OPEN"; // cash or bank: the store sends it back and records the reference
      continue;
    }
    try {
      const refund = await refundOrder({ storeId, orderId, paymentId: payment.id, amountInPaise: payment.leftInPaise, reason: `Order cancelled: ${reason}`.slice(0, 300), method: "GATEWAY", key: `cancel_${payment.id}`, actorUserId: actor.userId ?? null });
      if (refund.status === "FAILED") money = "OPEN";
      else if (refund.status === "PENDING" && money === "REFUNDED") money = "WAITING";
    } catch (err) {
      if (!(err instanceof RefundError)) throw err;
      money = "OPEN"; // the order stays cancelled and is listed under "Needs refund"
    }
  }
  return { money };
}
