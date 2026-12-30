import { prisma } from "@/lib/db";
import { tryIssueInvoiceTx } from "@/lib/gst/invoices";
import { addOrderEventTx, lockOrderTx, ORDER_TX, OrderError, refreshFulfillmentTx, type Actor } from "@/lib/orders/service";
import { canTransitionShipmentStatus, NOT_PICKED_UP, piecesSent, type ShipmentStatus } from "@/lib/orders/states";
import type { ReturnedPieces } from "@/lib/orders/refund-lines";
import { getStoreShippingAdapter } from "@/lib/shipping/registry";
import type { CreateShipmentResult, ShippingProviderKey } from "@/lib/shipping/types";

type NewShipment = {
  storeId: string; orderId: string; actor: Actor;
  /** Default: everything that is not packed yet. */
  items?: ReturnedPieces;
  provider?: ShippingProviderKey;
  /** The store sends it itself, or booked a courier on its own. */
  own?: { courierName: string; trackingNumber: string; trackingUrl: string | null };
};

/**
 * Packs pieces of an order into one parcel. The row comes first, so two clicks cannot book two
 * parcels; the courier is called outside the transaction (B-24, B-25).
 */
export async function createShipment(input: NewShipment): Promise<{ shipmentId: string; awbNumber: string }> {
  const { storeId, orderId, actor, own } = input;
  const adapter = own ? null : await getStoreShippingAdapter(storeId, input.provider);
  const { shipmentId, order, items } = await prisma.$transaction(async (tx) => {
    const locked = await lockOrderTx(tx, storeId, orderId);
    if (!["CONFIRMED", "READY_TO_SHIP", "SHIPPED"].includes(locked.status)) throw new OrderError("Only a confirmed order can be shipped.");
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, shipments: { include: { items: true } } } });
    const open = order.items.map((i) => ({ orderItemId: i.id, quantity: i.quantity - piecesSent(order, i.id) })).filter((i) => i.quantity > 0);
    const items = input.items?.filter((i) => i.quantity > 0) ?? open;
    if (open.length === 0) throw new OrderError("Everything in this order is packed already.");
    if (items.length === 0 || items.some((i) => i.quantity > (open.find((o) => o.orderItemId === i.orderItemId)?.quantity ?? 0))) throw new OrderError("Choose pieces that are not packed yet.");
    const all = items.reduce((sum, i) => sum + i.quantity, 0) === open.reduce((sum, i) => sum + i.quantity, 0);
    const cash = order.paymentStatus === "COD_PENDING";
    // One parcel, one amount at the door.
    if (cash && !all) throw new OrderError("A cash on delivery order has to go out in one parcel.");
    const row = await tx.shipment.create({
      data: { storeId, orderId, provider: adapter?.providerKey ?? "SELF_SHIP", awbNumber: "", courierName: own?.courierName ?? "", status: "PENDING", trackingUrl: own?.trackingUrl ?? null, codAmountInPaise: cash ? order.totalInPaise : 0, items: { create: items } },
    });
    return { shipmentId: row.id, order, items };
  }, ORDER_TX);

  let booked: CreateShipmentResult;
  try {
    const address = (order.shippingAddress ?? {}) as { addressLine?: string; addressLine2?: string | null; city?: string; pincode?: string };
    booked = own
      ? { awbNumber: own.trackingNumber, courierName: own.courierName, labelUrl: null }
      : await adapter!.createShipment({
          storeId, orderId, orderNumber: order.orderNumber, customerName: order.customerName, customerPhone: order.customerPhone,
          addressLine: [address.addressLine, address.addressLine2].filter(Boolean).join(", "), city: address.city ?? "", pincode: address.pincode ?? "",
          paymentMethod: order.paymentStatus === "COD_PENDING" ? "COD" : "PREPAID", totalInPaise: order.totalInPaise, weightGrams: 500,
          items: items.map((i) => {
            const line = order.items.find((l) => l.id === i.orderItemId)!;
            return { name: line.productNameSnapshot, quantity: i.quantity, priceInPaise: line.priceInPaiseSnapshot };
          }),
        });
  } catch (err) {
    console.error(`[shipping] booking failed for order ${orderId}:`, err instanceof Error ? err.message : "unknown error");
    await prisma.shipment.updateMany({ where: { id: shipmentId, status: "PENDING" }, data: { status: "CANCELLED" } });
    throw new OrderError("The courier did not accept this parcel. Nothing was booked. Please check the address and your courier settings.");
  }

  await prisma.$transaction(async (tx) => {
    const now = await lockOrderTx(tx, storeId, orderId);
    await tx.shipment.update({ where: { id: shipmentId }, data: { status: "BOOKED", awbNumber: booked.awbNumber, courierName: booked.courierName, labelUrl: booked.labelUrl, rawResponse: booked.raw as object | undefined } });
    const message = `Packed for ${booked.courierName}${booked.awbNumber && `, tracking number ${booked.awbNumber}`}.`;
    await tx.shipmentEvent.create({ data: { shipmentId, status: "BOOKED", message } });
    await addOrderEventTx(tx, now, { type: "SHIPMENT_CREATED", message, actor, visible: true, metadata: { shipmentId } });
    await tx.order.update({ where: { id: orderId }, data: { courierName: booked.courierName, trackingNumber: booked.awbNumber } });
    await refreshFulfillmentTx(tx, orderId, actor);
    await tryIssueInvoiceTx(tx, storeId, orderId, actor);
  }, ORDER_TX);
  return { shipmentId, awbNumber: booked.awbNumber };
}

const WORDS: Partial<Record<ShipmentStatus, string>> = {
  PICKUP_SCHEDULED: "Pickup arranged.", PICKED_UP: "The parcel left the shop.", IN_TRANSIT: "The parcel is on its way.", OUT_FOR_DELIVERY: "Out for delivery.", DELIVERED: "The parcel was delivered.",
  UNDELIVERED: "Delivery did not work this time.", RTO_INITIATED: "The parcel is going back to the shop.", RTO_DELIVERED: "The parcel is back in the shop.", CANCELLED: "The parcel was cancelled.", LOST: "The parcel was lost.",
};

/** What the courier or the store says about a parcel. The order follows. */
export async function moveShipment(input: { storeId: string; shipmentId: string; to: ShipmentStatus; actor: Actor; message?: string; location?: string }): Promise<void> {
  const { storeId, shipmentId, to, actor } = input;
  const found = await prisma.shipment.findFirst({ where: { id: shipmentId, storeId } });
  if (!found) throw new OrderError("Parcel not found.");
  if (to === "CANCELLED" && NOT_PICKED_UP.includes(found.status)) await cancelWithCourier(found);
  await prisma.$transaction(async (tx) => {
    const order = await lockOrderTx(tx, storeId, found.orderId);
    const now = await tx.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    if (now.status === to) return; // the same news twice
    if (!canTransitionShipmentStatus(now.status, to)) throw new OrderError("This step is not possible for the parcel any more. Please reload the page.");
    const at = new Date();
    await tx.shipment.update({ where: { id: shipmentId }, data: { status: to, ...(!NOT_PICKED_UP.includes(to) && to !== "CANCELLED" && !now.shippedAt ? { shippedAt: at } : {}), ...(to === "DELIVERED" ? { deliveredAt: at } : {}) } });
    const message = input.message ?? WORDS[to] ?? to;
    await tx.shipmentEvent.create({ data: { shipmentId, status: to, message, location: input.location ?? null } });
    await addOrderEventTx(tx, order, { type: to === "CANCELLED" ? "SHIPMENT_CANCELLED" : "TRACKING_UPDATED", message, actor, visible: to !== "CANCELLED", metadata: { shipmentId, status: to } });
    await refreshFulfillmentTx(tx, order.id, actor);
  }, ORDER_TX);
}

/** Before our own change, so that we never call a parcel cancelled that the courier still collects. */
export async function cancelWithCourier(shipment: { storeId: string; provider: string; awbNumber: string }): Promise<void> {
  if (shipment.provider === "SELF_SHIP" || !shipment.awbNumber) return;
  const refused = new OrderError("The courier did not cancel the parcel. Please cancel it in your courier account first.");
  const adapter = await getStoreShippingAdapter(shipment.storeId, shipment.provider as ShippingProviderKey);
  if (adapter.providerKey !== shipment.provider) throw refused;
  const answer = await adapter.cancel(shipment.awbNumber).catch(() => ({ ok: false }));
  if (!answer.ok) throw refused;
}
