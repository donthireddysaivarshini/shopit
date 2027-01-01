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
export function shopperStatus(order: { status: string; paymentStatus: string; fulfillmentStatus: string; paymentMethod: string; fulfilmentType?: string; processingAt?: Date | null }): string {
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
  if (order.processingAt) return paymentStatus === "COD_PENDING" ? (pickup ? "Being prepared, pay when you collect" : "Being prepared, pay on delivery") : "Being prepared";
  return paymentStatus === "COD_PENDING" ? (pickup ? "Order confirmed, pay when you collect" : "Order confirmed, pay on delivery") : "Order confirmed";
}

type OrderFacts = { status: string; paymentStatus: string; fulfillmentStatus: string; paymentMethod: string; fulfilmentType?: string; processingAt?: Date | null };

/** The way of an order in six steps, or five when the customer collects it. "at" is the step it has reached; null: it was stopped. */
export function orderPath(order: OrderFacts): { steps: string[]; at: number | null } {
  const pickup = order.fulfilmentType === "PICKUP";
  const steps = pickup ? ["Received", "Confirmed", "Processing", "Ready to collect", "Collected"] : ["Received", "Confirmed", "Processing", "Packed", "On the way", "Delivered"];
  const place: Partial<Record<OrderStatusKey, number>> = { PENDING_PAYMENT: 0, PAID: 0, CONFIRMED: order.processingAt ? 2 : 1, READY_TO_SHIP: 3, SHIPPED: pickup ? 3 : 4 };
  if (["CANCELLED", "FAILED"].includes(order.status)) return { steps, at: null };
  return { steps, at: place[order.status as OrderStatusKey] ?? steps.length - 1 };
}

/** When each step of orderPath was reached, from the history of the order. */
export function pathTimes(order: { placedAt: Date; processingAt?: Date | null; fulfilmentType?: string }, events: { toStatus: string | null; createdAt: Date }[]): (Date | null)[] {
  const at = (to: string) => events.filter((e) => e.toStatus === to).reduce<Date | null>((last, e) => (!last || e.createdAt > last ? e.createdAt : last), null);
  const start = [order.placedAt, at("CONFIRMED"), order.processingAt ?? null, at("READY_TO_SHIP")];
  return order.fulfilmentType === "PICKUP" ? [...start, at("DELIVERED")] : [...start, at("SHIPPED"), at("DELIVERED")];
}

export type OrderStep = "CONFIRMED" | "PROCESSING" | "PACKED" | "SHIPPED" | "DELIVERED" | "CANCELLED";
/**
 * The steps staff can choose now (§2.3). Packing, sending and delivering are steps of the parcel, so they
 * are offered only while one parcel of the store itself carries everything; anything else is done with the
 * parcels on the page of the order. An unpaid online order can only be cancelled.
 */
export function possibleSteps(order: OrderFacts, shipments: { status: string; direction?: string; provider: string }[], trackedProviders: readonly string[]): OrderStep[] {
  const live = shipments.filter(isLiveShipment);
  const pickup = order.fulfilmentType === "PICKUP";
  if (live.some((s) => s.status === "PENDING")) return [];
  switch (order.status) {
    case "PENDING_PAYMENT": return order.paymentMethod === "COD" ? ["CONFIRMED", "CANCELLED"] : ["CANCELLED"];
    case "PAID": return ["CONFIRMED", "CANCELLED"];
    case "CONFIRMED": return [...(order.processingAt ? [] : ["PROCESSING" as const]), "PACKED", ...(pickup ? [] : ["SHIPPED" as const]), "CANCELLED"];
    case "READY_TO_SHIP":
    case "SHIPPED": {
      const back = live.length > 0 && live.every((s) => ["RTO_DELIVERED", "LOST"].includes(s.status));
      const cancel: OrderStep[] = order.status === "READY_TO_SHIP" || back ? ["CANCELLED"] : [];
      const simple = live.length === 1 && !trackedProviders.includes(live[0].provider) && !["PARTIALLY_FULFILLED", "RTO"].includes(order.fulfillmentStatus);
      if (!simple) return cancel;
      return [...(order.status === "READY_TO_SHIP" && !pickup ? ["SHIPPED" as const] : []), ...(canTransitionShipmentStatus(live[0].status, "DELIVERED") ? ["DELIVERED" as const] : []), ...cancel];
    }
    default: return [];
  }
}
export const stepWords = (pickup: boolean): Record<OrderStep, string> => ({ CONFIRMED: "Confirmed", PROCESSING: "Processing", PACKED: pickup ? "Ready to collect" : "Packed", SHIPPED: "Shipped", DELIVERED: pickup ? "Collected" : "Delivered", CANCELLED: "Cancelled" });

/** What the merchant does next, in a few words for the list and one sentence for the order (MERCHANT_DASHBOARD §9.2). */
export function merchantNextStep(order: OrderFacts, more: { moneyToReturn?: boolean; courierReports?: boolean } = {}): { title: string; text: string } {
  const pickup = order.fulfilmentType === "PICKUP";
  const cash = order.paymentStatus === "COD_PENDING";
  if (more.moneyToReturn) return { title: "Send the money back", text: "The customer paid, but this order is closed or was paid twice. Use Refund below." };
  switch (order.status) {
    case "PENDING_PAYMENT":
      return order.paymentMethod === "COD"
        ? { title: "Confirm the order", text: "The customer pays in cash. Call them if you are not sure, then confirm." }
        : { title: "Wait for the payment", text: "Do not send anything yet. The order goes on by itself when the payment provider reports the money." };
    case "PAID": return { title: "Confirm the order", text: "The money is here, but there was not enough stock. Confirm when you have the items, or cancel and refund." };
    case "CONFIRMED": return { title: pickup ? "Prepare the order" : order.processingAt ? "Pack the order" : "Prepare and pack the order", text: pickup ? "Put the items together. The customer is told that the order is ready when you press the button." : "Put the items in a parcel, say who delivers it and press Pack parcel." };
    case "READY_TO_SHIP": return pickup ? { title: "Hand it to the customer", text: `Press Collected when the customer has the order${cash ? " and has paid" : ""}.` } : { title: "Hand over the parcel", text: more.courierReports ? "Give it to the courier. The courier reports each step." : "Press Handed over when the parcel leaves your shop." };
    case "SHIPPED":
      if (order.fulfillmentStatus === "RTO") return { title: "The parcel comes back", text: "When it is back in your shop, pack it again or cancel the order." };
      if (order.fulfillmentStatus === "PARTIALLY_FULFILLED") return { title: "Pack the rest", text: "Some items of this order are not packed yet." };
      return more.courierReports ? { title: "On the way", text: "The courier reports the delivery. There is nothing for you to do." } : { title: "Mark as delivered", text: `Press Delivered when the customer has the parcel${cash ? " and has paid in cash" : ""}.` };
    case "RETURN_REQUESTED": return { title: "Answer the return", text: "The customer wants to send items back. Approve or decline it under Returns." };
    default: return { title: "Nothing to do", text: { CANCELLED: "This order was cancelled.", FAILED: "The customer did not pay in time, so this order was closed.", RETURNED: "All items came back." }[order.status] ?? "This order is finished." };
  }
}

/** Order.status in words for the merchant. */
export function merchantStatus(order: OrderFacts): string {
  const pickup = order.fulfilmentType === "PICKUP";
  const words: Partial<Record<OrderStatusKey, string>> = {
    PENDING_PAYMENT: order.paymentMethod === "COD" ? "To confirm" : "Waiting for payment", PAID: "Paid, to confirm", CONFIRMED: order.processingAt ? "Processing" : "Confirmed", READY_TO_SHIP: pickup ? "Ready to collect" : "Packed",
    SHIPPED: order.fulfillmentStatus === "RTO" ? "Coming back" : "Shipped", DELIVERED: pickup ? "Collected" : "Delivered", RETURN_REQUESTED: "Return requested", RETURNED: "Returned", CANCELLED: "Cancelled", FAILED: "Not paid",
  };
  return words[order.status as OrderStatusKey] ?? order.status;
}
export const PAYMENT_WORDS: Record<string, string> = { UNPAID: "Not paid yet", PENDING: "Payment is being checked", PAID: "Paid", PARTIALLY_REFUNDED: "Partly refunded", REFUNDED: "Refunded", FAILED: "Payment failed", COD_PENDING: "Cash to collect", COD_COLLECTED: "Cash collected" };
export const DELIVERY_WORDS: Record<string, string> = { UNFULFILLED: "Not packed", PARTIALLY_FULFILLED: "Partly packed", FULFILLED: "Packed", IN_TRANSIT: "On the way", DELIVERED: "Delivered", RTO: "Coming back", RETURNED: "Returned" };
