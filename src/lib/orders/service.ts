import type { Order, OrderStatus, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { convertReservationsAndDeductStockTx } from "@/lib/inventory";
import { queueOrderEmailsTx } from "@/lib/notifications/queue";
import { refreshPaymentStatusTx } from "@/lib/orders/payment-status";
import { canTransitionOrderStatus, deriveFulfillment, isOpenReturn, piecesSent, statusFromShipments, type OrderStatusKey } from "@/lib/orders/states";

/**
 * The only place that changes Order.status and Order.fulfillmentStatus (ADR-019, PO-STAT-01, 02).
 * Every change is checked against the table, made only from the expected status, and leaves one event.
 */
type Tx = Prisma.TransactionClient;
export type Actor = { type: "STAFF" | "CUSTOMER" | "SYSTEM" | "WEBHOOK"; userId?: string | null };
export const SYSTEM: Actor = { type: "SYSTEM" };

/** A reason a person can act on. */
export class OrderError extends Error {}

export const ORDER_TX = { maxWait: 15_000, timeout: 30_000 };

export async function lockOrderTx(tx: Tx, storeId: string, orderId: string): Promise<Order> {
  await tx.$executeRaw`SELECT 1 FROM "Order" WHERE id = ${orderId} AND "storeId" = ${storeId} FOR UPDATE`;
  const order = await tx.order.findFirst({ where: { id: orderId, storeId } });
  if (!order) throw new OrderError("Order not found.");
  return order;
}

export async function addOrderEventTx(tx: Tx, order: { id: string; storeId: string }, event: { type: string; message: string; actor?: Actor; visible?: boolean; fromStatus?: string; toStatus?: string; metadata?: Prisma.InputJsonValue }): Promise<void> {
  const { actor = SYSTEM, visible = false, ...rest } = event;
  await tx.orderEvent.create({ data: { orderId: order.id, storeId: order.storeId, ...rest, actorType: actor.type, actorUserId: actor.userId ?? null, isCustomerVisible: visible } });
  await queueOrderEmailsTx(tx, order, { ...rest, actorType: actor.type });
}

/** Call with the order row locked, or let the condition on the old status decide a race. */
export async function setOrderStatusTx(tx: Tx, order: { id: string; storeId: string; status: string }, to: OrderStatusKey, input: { actor: Actor; message: string; type?: string; data?: Prisma.OrderUpdateManyMutationInput; metadata?: Prisma.InputJsonValue }): Promise<void> {
  if (!canTransitionOrderStatus(order.status, to)) throw new OrderError(`An order that is ${order.status.replace(/_/g, " ").toLowerCase()} cannot become ${to.replace(/_/g, " ").toLowerCase()}.`);
  const { count } = await tx.order.updateMany({ where: { id: order.id, storeId: order.storeId, status: order.status as OrderStatus }, data: { ...input.data, status: to } });
  if (count === 0) throw new OrderError("Somebody else changed this order just now. Please reload the page.");
  await addOrderEventTx(tx, order, { type: input.type ?? "STATUS_CHANGED", message: input.message, actor: input.actor, visible: true, fromStatus: order.status, toStatus: to, metadata: input.metadata });
}

const STEP_MESSAGE = { CONFIRMED: "The parcel was cancelled. The order waits for packing again.", READY_TO_SHIP: "Packed and ready for pickup.", SHIPPED: "Handed over for delivery.", DELIVERED: "Delivered." };

/** Call after every change of a parcel or a return, with the order row locked. */
export async function refreshFulfillmentTx(tx: Tx, orderId: string, actor: Actor): Promise<void> {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, shipments: { include: { items: true } } } });
  for (const item of order.items) {
    const fulfilledQuantity = piecesSent(order, item.id);
    if (fulfilledQuantity !== item.fulfilledQuantity) await tx.orderItem.update({ where: { id: item.id }, data: { fulfilledQuantity } });
  }
  await tx.order.update({ where: { id: orderId }, data: { fulfillmentStatus: deriveFulfillment(order) } });
  const to = statusFromShipments(order.status, order);
  if (!to || to === order.status) return;
  const step = async (from: string, next: keyof typeof STEP_MESSAGE) => setOrderStatusTx(tx, { ...order, status: from }, next, { actor, message: STEP_MESSAGE[next] });
  if (to === "DELIVERED" && order.status !== "SHIPPED") await step(order.status, "SHIPPED");
  await step(to === "DELIVERED" ? "SHIPPED" : order.status, to);
  if (to === "DELIVERED" && order.paymentMethod === "COD") {
    // The cash was taken at the door (§3.1).
    const now = new Date();
    const { count } = await tx.payment.updateMany({ where: { orderId, provider: "COD", status: { not: "SUCCESS" } }, data: { status: "SUCCESS", capturedAt: now, verifiedAt: now } });
    if (count > 0) await tx.order.update({ where: { id: orderId }, data: { paidAt: now } });
    if (count > 0) await addOrderEventTx(tx, order, { type: "COD_COLLECTED", message: "Cash collected on delivery.", actor });
    await refreshPaymentStatusTx(tx, orderId);
  }
}

/** Staff accept a cash order that was held, or a paid order after the missing stock came in. */
export async function confirmOrder(storeId: string, orderId: string, actor: Actor): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const order = await lockOrderTx(tx, storeId, orderId);
    // Money is never confirmed by hand for an online order (PO-REC-02).
    if (order.status === "PENDING_PAYMENT" && order.paymentMethod !== "COD") throw new OrderError("This order is waiting for its online payment. It is confirmed by itself when the payment arrives.");
    if (!["PENDING_PAYMENT", "PAID"].includes(order.status)) throw new OrderError("This order is confirmed already or closed.");
    if ((await convertReservationsAndDeductStockTx(tx, orderId)).length > 0) throw new OrderError("There is still not enough stock for every item. Add stock first, or cancel the order.");
    await setOrderStatusTx(tx, order, "CONFIRMED", { actor, message: "Order confirmed." });
  }, ORDER_TX);
}

/** The store starts to work on a confirmed order. A milestone, so reports and payments do not notice (ADR-046). */
export async function startProcessing(storeId: string, orderId: string, actor: Actor): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const order = await lockOrderTx(tx, storeId, orderId);
    if (order.status !== "CONFIRMED") throw new OrderError("Only a confirmed order that is not packed yet can be set to processing.");
    if (order.processingAt) throw new OrderError("This order is being processed already.");
    await tx.order.update({ where: { id: orderId }, data: { processingAt: new Date() } });
    await addOrderEventTx(tx, order, { type: "PROCESSING_STARTED", message: "The store is preparing the order.", actor, visible: true });
  }, ORDER_TX);
}

/** When no request is open: back to "delivered", or "returned" when every piece came back. */
export async function settleReturnsTx(tx: Tx, storeId: string, orderId: string, actor: Actor): Promise<void> {
  const order = await tx.order.findFirstOrThrow({ where: { id: orderId, storeId }, include: { items: true, returnRequests: true } });
  if (order.status !== "RETURN_REQUESTED" || order.returnRequests.some(isOpenReturn)) return;
  const all = order.items.every((i) => i.returnedQuantity >= i.quantity);
  await setOrderStatusTx(tx, order, all ? "RETURNED" : "DELIVERED", { actor, message: all ? "Everything came back." : "The return is finished." });
}
