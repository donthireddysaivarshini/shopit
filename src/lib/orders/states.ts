/** Tables and derivations of the order model, without a database (PAYMENT_AND_ORDER_WORKFLOWS §2). */
export type OrderStatusKey = "PENDING_PAYMENT" | "PAID" | "CONFIRMED" | "READY_TO_SHIP" | "SHIPPED" | "FULFILLED" | "DELIVERED" | "RETURN_REQUESTED" | "RETURNED" | "REFUNDED" | "CANCELLED" | "FAILED";

/** §2.3. FULFILLED and REFUNDED stay in the database type only; nothing leads to them any more. */
const ORDER_STEPS: Record<OrderStatusKey, readonly OrderStatusKey[]> = {
  PENDING_PAYMENT: ["PAID", "CONFIRMED", "FAILED", "CANCELLED"],
  PAID: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["READY_TO_SHIP", "SHIPPED", "CANCELLED"],
  READY_TO_SHIP: ["CONFIRMED", "SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED", "CANCELLED"],
  DELIVERED: ["RETURN_REQUESTED"],
  RETURN_REQUESTED: ["DELIVERED", "RETURNED"],
  RETURNED: [], CANCELLED: [], FAILED: [], FULFILLED: [], REFUNDED: [],
};
export const canTransitionOrderStatus = (from: string, to: string): boolean => ORDER_STEPS[from as OrderStatusKey]?.includes(to as OrderStatusKey) ?? false;

export type ShipmentStatus = "PENDING" | "BOOKED" | "PICKUP_SCHEDULED" | "PICKED_UP" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "DELIVERED" | "UNDELIVERED" | "RTO_INITIATED" | "RTO_DELIVERED" | "CANCELLED" | "LOST";

/** §2.5. A courier may skip a scan, so a parcel can jump forward, never back. */
const SHIPMENT_STEPS: Record<ShipmentStatus, readonly ShipmentStatus[]> = {
  PENDING: ["BOOKED", "CANCELLED"],
  BOOKED: ["PICKUP_SCHEDULED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  PICKUP_SCHEDULED: ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  PICKED_UP: ["IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "UNDELIVERED", "RTO_INITIATED", "LOST"],
  IN_TRANSIT: ["OUT_FOR_DELIVERY", "DELIVERED", "UNDELIVERED", "RTO_INITIATED", "LOST"],
  OUT_FOR_DELIVERY: ["DELIVERED", "UNDELIVERED", "RTO_INITIATED", "LOST"],
  UNDELIVERED: ["OUT_FOR_DELIVERY", "DELIVERED", "RTO_INITIATED", "LOST"],
  RTO_INITIATED: ["RTO_DELIVERED", "LOST"],
  DELIVERED: [], RTO_DELIVERED: [], CANCELLED: [], LOST: [],
};
export const canTransitionShipmentStatus = (from: string, to: string): boolean => SHIPMENT_STEPS[from as ShipmentStatus]?.includes(to as ShipmentStatus) ?? false;

/** Nothing has left the shop yet, so it can still be called back. */
export const NOT_PICKED_UP = ["PENDING", "BOOKED", "PICKUP_SCHEDULED"];
const COMING_BACK = ["RTO_INITIATED", "RTO_DELIVERED", "LOST"];
export const isLiveShipment = (s: { status: string; direction?: string }) => s.status !== "CANCELLED" && s.direction !== "REVERSE";

export type FulfillmentStatus = "UNFULFILLED" | "PARTIALLY_FULFILLED" | "FULFILLED" | "IN_TRANSIT" | "DELIVERED" | "RTO" | "RETURNED";
export type FulfillmentFacts = {
  items: { id: string; quantity: number; returnedQuantity: number }[];
  shipments: { status: string; direction?: string; items: { orderItemId: string; quantity: number }[] }[];
};

/** Pieces of one line that are packed, on their way or delivered. Pieces that come back do not count. */
export const piecesSent = (facts: Pick<FulfillmentFacts, "shipments">, itemId: string, status?: string) =>
  facts.shipments
    .filter((s) => isLiveShipment(s) && !COMING_BACK.includes(s.status) && (!status || s.status === status))
    .flatMap((s) => s.items)
    .reduce((sum, i) => sum + (i.orderItemId === itemId ? i.quantity : 0), 0);

/** The first rule that fits wins (§2.5). */
export function deriveFulfillment(facts: FulfillmentFacts): FulfillmentStatus {
  const live = facts.shipments.filter(isLiveShipment);
  if (live.length === 0) return "UNFULFILLED";
  const every = (test: (i: FulfillmentFacts["items"][number]) => boolean) => facts.items.every(test);
  const delivered = every((i) => piecesSent(facts, i.id, "DELIVERED") >= i.quantity);
  if (delivered) return every((i) => i.returnedQuantity >= i.quantity) ? "RETURNED" : "DELIVERED";
  if (!every((i) => piecesSent(facts, i.id) >= i.quantity)) return live.some((s) => COMING_BACK.includes(s.status)) ? "RTO" : "PARTIALLY_FULFILLED";
  return live.some((s) => !NOT_PICKED_UP.includes(s.status) && !COMING_BACK.includes(s.status)) ? "IN_TRANSIT" : "FULFILLED";
}

/** Where the parcels say the order is. Null: they say nothing, the order keeps its status. */
export function statusFromShipments(current: string, facts: FulfillmentFacts): "CONFIRMED" | "READY_TO_SHIP" | "SHIPPED" | "DELIVERED" | null {
  if (!["CONFIRMED", "READY_TO_SHIP", "SHIPPED"].includes(current)) return null;
  const live = facts.shipments.filter((s) => isLiveShipment(s) && s.status !== "PENDING");
  if (live.length > 0 && deriveFulfillment(facts) === "DELIVERED") return "DELIVERED";
  if (current === "SHIPPED" || live.some((s) => !NOT_PICKED_UP.includes(s.status))) return "SHIPPED";
  return live.length > 0 ? "READY_TO_SHIP" : "CONFIRMED";
}

export type ReturnStatus = "REQUESTED" | "APPROVED" | "PICKUP_SCHEDULED" | "RECEIVED" | "REFUNDED" | "REJECTED";
/** §2.6. REFUNDED is set by the refund itself, never by a button. */
const RETURN_STEPS: Record<ReturnStatus, readonly ReturnStatus[]> = {
  REQUESTED: ["APPROVED", "REJECTED"],
  APPROVED: ["PICKUP_SCHEDULED", "RECEIVED", "REJECTED"],
  PICKUP_SCHEDULED: ["APPROVED", "RECEIVED"],
  RECEIVED: ["REFUNDED", "REJECTED"],
  REFUNDED: [], REJECTED: [],
};
export const canTransitionReturn = (from: string, to: string): boolean => RETURN_STEPS[from as ReturnStatus]?.includes(to as ReturnStatus) ?? false;
export const isOpenReturn = (r: { status: string; resolvedAt: Date | null }) => !["REFUNDED", "REJECTED"].includes(r.status) && r.resolvedAt === null;

/** What a shopper reads, from all three fields together (PO-STAT-05, SF-TRK-07). */
export function shopperStatus(order: { status: string; paymentStatus: string; fulfillmentStatus: string; paymentMethod: string; fulfilmentType?: string }): string {
  const pickup = order.fulfilmentType === "PICKUP";
  const { status, paymentStatus, fulfillmentStatus: goods } = order;
  if (status === "CANCELLED") return paymentStatus === "REFUNDED" ? "Cancelled, refunded" : "Cancelled";
  if (status === "FAILED") return "Payment failed";
  if (status === "PENDING_PAYMENT") return paymentStatus === "COD_PENDING" ? "Order received" : "Payment pending";
  if (status === "RETURN_REQUESTED") return "Return requested";
  if (status === "RETURNED") return paymentStatus === "REFUNDED" ? "Refunded" : "Returned";
  if (status === "DELIVERED") return pickup ? "Collected" : "Delivered";
  if (status === "SHIPPED") return goods === "RTO" ? "Returning to the seller" : goods === "PARTIALLY_FULFILLED" ? "Partly shipped" : "Shipped";
  if (status === "READY_TO_SHIP") return pickup ? "Ready to collect" : "Packed";
  if (status === "PAID") return "Payment received";
  return paymentStatus === "COD_PENDING" ? (pickup ? "Order confirmed, pay when you collect" : "Order confirmed, pay on delivery") : "Order confirmed";
}
