import { prisma } from "@/lib/db";
import { tryIssueInvoiceTx } from "@/lib/gst/invoices";
import { addOrderEventTx, lockOrderTx, ORDER_TX, OrderError, refreshFulfillmentTx, SYSTEM, type Actor } from "@/lib/orders/service";
import { canTransitionShipmentStatus, NOT_PICKED_UP, piecesSent, type ShipmentStatus } from "@/lib/orders/states";
import type { ReturnedPieces } from "@/lib/orders/refund-lines";
import { getStoreShippingAdapter } from "@/lib/shipping/registry";
import { CourierRefusedError, type CreateShipmentResult, type ShippingProviderKey } from "@/lib/shipping/types";

/** Used when no product of the parcel has a weight. */
const DEFAULT_WEIGHT_GRAMS = 500;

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
  const provider = own ? "SELF_SHIP" : (await getStoreShippingAdapter(storeId, input.provider)).providerKey;
  const shipmentId = await prisma.$transaction(async (tx) => {
    const locked = await lockOrderTx(tx, storeId, orderId);
    if (!["CONFIRMED", "READY_TO_SHIP", "SHIPPED"].includes(locked.status)) throw new OrderError("Only a confirmed order can be shipped.");
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, shipments: { include: { items: true } } } });
    if (order.shipments.some((s) => s.status === "PENDING")) throw new OrderError("A parcel of this order is being booked. We finish it for you; please look again in a few minutes.");
    const open = order.items.map((i) => ({ orderItemId: i.id, quantity: i.quantity - piecesSent(order, i.id) })).filter((i) => i.quantity > 0);
    const items = input.items?.filter((i) => i.quantity > 0) ?? open;
    if (open.length === 0) throw new OrderError("Everything in this order is packed already.");
    if (items.length === 0 || items.some((i) => i.quantity > (open.find((o) => o.orderItemId === i.orderItemId)?.quantity ?? 0))) throw new OrderError("Choose pieces that are not packed yet.");
    const all = items.reduce((sum, i) => sum + i.quantity, 0) === open.reduce((sum, i) => sum + i.quantity, 0);
    const cash = order.paymentStatus === "COD_PENDING";
    // One parcel, one amount at the door.
    if (cash && !all) throw new OrderError("A cash on delivery order has to go out in one parcel.");
    const row = await tx.shipment.create({
      data: { storeId, orderId, provider, awbNumber: own?.trackingNumber ?? "", courierName: own?.courierName ?? "", status: "PENDING", trackingUrl: own?.trackingUrl ?? null, codAmountInPaise: cash ? order.totalInPaise : 0, items: { create: items } },
    });
    return row.id;
  }, ORDER_TX);
  return bookShipment(storeId, shipmentId, actor);
}

/**
 * Books a waiting parcel, and can be repeated: the courier knows the parcel by our id. After an
 * unclear answer the parcel stays waiting and the worker asks again (SHIPPING §7, AC-SHIP-02).
 */
export async function bookShipment(storeId: string, shipmentId: string, actor: Actor): Promise<{ shipmentId: string; awbNumber: string }> {
  const parcel = await prisma.shipment.findFirstOrThrow({
    where: { id: shipmentId, storeId }, include: { items: { include: { orderItem: { include: { product: { select: { weightGrams: true } } } } } }, order: true },
  });
  if (parcel.status !== "PENDING") return { shipmentId, awbNumber: parcel.awbNumber };
  const { order } = parcel;
  let booked: CreateShipmentResult;
  if (parcel.courierName) booked = { awbNumber: parcel.awbNumber, courierName: parcel.courierName, labelUrl: null };
  else {
    try {
      const adapter = await getStoreShippingAdapter(storeId, parcel.provider as ShippingProviderKey);
      // Another courier would not know what was asked before.
      if (adapter.providerKey !== parcel.provider) throw new CourierRefusedError("This courier is switched off. Switch it on, or send the parcel yourself.");
      const address = (order.shippingAddress ?? {}) as Record<string, string | null | undefined>;
      booked = await adapter.createShipment({
        storeId, orderId: order.id, orderNumber: order.orderNumber, shipmentId, customerName: address.recipientName ?? order.customerName, customerPhone: address.phone ?? order.customerPhone,
        addressLine: [address.addressLine, address.addressLine2, address.landmark].filter(Boolean).join(", "), city: address.city ?? "", state: address.state ?? "", pincode: address.pincode ?? "",
        paymentMethod: parcel.codAmountInPaise > 0 ? "COD" : "PREPAID",
        totalInPaise: parcel.codAmountInPaise || parcel.items.reduce((sum, i) => sum + i.quantity * i.orderItem.priceInPaiseSnapshot, 0),
        weightGrams: parcel.items.reduce((sum, i) => sum + i.quantity * (i.orderItem.product?.weightGrams ?? 0), 0) || DEFAULT_WEIGHT_GRAMS,
        items: parcel.items.map(({ quantity, orderItem }) => ({ name: orderItem.productNameSnapshot, sku: orderItem.skuSnapshot, quantity, priceInPaise: orderItem.priceInPaiseSnapshot })),
      });
    } catch (err) {
      console.error(`[shipping] booking of parcel ${shipmentId}:`, err instanceof Error ? err.message : "unknown error");
      if (!(err instanceof CourierRefusedError)) throw new OrderError("The courier did not answer clearly. We keep asking and show the parcel here when it is booked. Please do not book it again.");
      await prisma.shipment.updateMany({ where: { id: shipmentId, status: "PENDING" }, data: { status: "CANCELLED" } });
      throw new OrderError(`Nothing was booked. ${err.message}`);
    }
  }

  await prisma.$transaction(async (tx) => {
    const now = await lockOrderTx(tx, storeId, order.id);
    const { count } = await tx.shipment.updateMany({ where: { id: shipmentId, status: "PENDING" }, data: { status: "BOOKED", awbNumber: booked.awbNumber, courierName: booked.courierName, labelUrl: booked.labelUrl, rawResponse: booked.raw as object | undefined } });
    if (count === 0) return; // the worker was faster
    const message = `Packed for ${booked.courierName}${booked.awbNumber && `, tracking number ${booked.awbNumber}`}.`;
    await tx.shipmentEvent.create({ data: { shipmentId, status: "BOOKED", message } });
    await addOrderEventTx(tx, now, { type: "SHIPMENT_CREATED", message, actor, visible: true, metadata: { shipmentId } });
    await tx.order.update({ where: { id: order.id }, data: { courierName: booked.courierName, trackingNumber: booked.awbNumber } });
    await refreshFulfillmentTx(tx, order.id, actor);
    await tryIssueInvoiceTx(tx, storeId, order.id, actor);
  }, ORDER_TX);
  return { shipmentId, awbNumber: booked.awbNumber };
}

/** Every 5 minutes in the worker: parcels whose booking had no clear end. */
export async function finishWaitingShipments(now = new Date()): Promise<number> {
  const waiting = await prisma.shipment.findMany({ where: { status: "PENDING", direction: "FORWARD", createdAt: { lt: new Date(now.getTime() - 3 * 60_000) } }, orderBy: { createdAt: "asc" }, take: 100, select: { id: true, storeId: true } });
  let done = 0;
  for (const { id, storeId } of waiting) {
    await bookShipment(storeId, id, SYSTEM).then(() => (done += 1), (err: unknown) => {
      if (!(err instanceof OrderError)) console.error(`[shipping] parcel ${id}:`, err instanceof Error ? err.message : "unknown error");
    });
  }
  return done;
}

const WORDS: Partial<Record<ShipmentStatus, string>> = {
  PICKUP_SCHEDULED: "Pickup arranged.", PICKED_UP: "The parcel left the shop.", IN_TRANSIT: "The parcel is on its way.", OUT_FOR_DELIVERY: "Out for delivery.", DELIVERED: "The parcel was delivered.",
  UNDELIVERED: "Delivery did not work this time.", RTO_INITIATED: "The parcel is going back to the shop.", RTO_DELIVERED: "The parcel is back in the shop.", CANCELLED: "The parcel was cancelled.", LOST: "The parcel was lost.",
};

/** What the courier or the store says about a parcel. The order follows. */
export async function moveShipment(input: { storeId: string; shipmentId: string; to: ShipmentStatus; actor: Actor; /** When the courier saw it; its own steps are saved by the tracking. */ at?: Date }): Promise<void> {
  const { storeId, shipmentId, to, actor } = input;
  const found = await prisma.shipment.findFirst({ where: { id: shipmentId, storeId } });
  if (!found) throw new OrderError("Parcel not found.");
  if (found.status === "PENDING") throw new OrderError("This parcel is still being booked. Please wait a few minutes.");
  if (to === "CANCELLED" && !input.at && NOT_PICKED_UP.includes(found.status)) await cancelWithCourier(found);
  await prisma.$transaction(async (tx) => {
    const order = await lockOrderTx(tx, storeId, found.orderId);
    const now = await tx.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    if (now.status === to) return; // the same news twice
    if (!canTransitionShipmentStatus(now.status, to)) throw new OrderError("This step is not possible for the parcel any more. Please reload the page.");
    const at = input.at ?? new Date();
    await tx.shipment.update({ where: { id: shipmentId }, data: { status: to, ...(!NOT_PICKED_UP.includes(to) && to !== "CANCELLED" && !now.shippedAt ? { shippedAt: at } : {}), ...(to === "DELIVERED" ? { deliveredAt: at } : {}) } });
    const message = WORDS[to] ?? to;
    if (!input.at) await tx.shipmentEvent.create({ data: { shipmentId, status: to, message } });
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
