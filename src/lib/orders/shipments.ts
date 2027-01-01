import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { moveReturn } from "@/lib/orders/returns";
import { suggestParcel, type ParcelSize } from "@/lib/shipping/parcel";
import { tryIssueInvoiceTx } from "@/lib/gst/invoices";
import { addOrderEventTx, lockOrderTx, ORDER_TX, OrderError, refreshFulfillmentTx, SYSTEM, type Actor } from "@/lib/orders/service";
import { canTransitionShipmentStatus, NOT_PICKED_UP, piecesSent, type ShipmentStatus } from "@/lib/orders/states";
import type { ReturnedPieces } from "@/lib/orders/refund-lines";
import { getStoreShippingAdapter } from "@/lib/shipping/registry";
import { CourierRefusedError, type CreateShipmentInput, type CreateShipmentResult, type ShippingProviderKey } from "@/lib/shipping/types";

const sizeData = (p?: ParcelSize) => (p ? { weightGrams: p.weightGrams, dimensionsCm: { length: p.length, breadth: p.breadth, height: p.height } } : {});
const PARCEL = { items: { include: { orderItem: { include: { product: { select: { weightGrams: true, dimensionsCm: true } } } } } }, order: true } as const;
type Parcel = Prisma.ShipmentGetPayload<{ include: typeof PARCEL }>;

type NewShipment = {
  storeId: string; orderId: string; actor: Actor;
  /** Default: everything that is not packed yet. */
  items?: ReturnedPieces;
  provider?: ShippingProviderKey;
  /** Default: from the products. */
  parcel?: ParcelSize;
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
    if (order.shipments.some((s) => s.status === "PENDING" && s.direction === "FORWARD")) throw new OrderError("A parcel of this order is being booked. We finish it for you; please look again in a few minutes.");
    const open = order.items.map((i) => ({ orderItemId: i.id, quantity: i.quantity - piecesSent(order, i.id) })).filter((i) => i.quantity > 0);
    const items = input.items?.filter((i) => i.quantity > 0) ?? open;
    if (open.length === 0) throw new OrderError("Everything in this order is packed already.");
    if (items.length === 0 || items.some((i) => i.quantity > (open.find((o) => o.orderItemId === i.orderItemId)?.quantity ?? 0))) throw new OrderError("Choose pieces that are not packed yet.");
    const all = items.reduce((sum, i) => sum + i.quantity, 0) === open.reduce((sum, i) => sum + i.quantity, 0);
    const cash = order.paymentStatus === "COD_PENDING";
    // One parcel, one amount at the door.
    if (cash && !all) throw new OrderError("A cash on delivery order has to go out in one parcel.");
    const row = await tx.shipment.create({
      data: { storeId, orderId, provider, awbNumber: own?.trackingNumber ?? "", courierName: own?.courierName ?? "", status: "PENDING", trackingUrl: own?.trackingUrl ?? null, codAmountInPaise: cash ? order.totalInPaise : 0, ...sizeData(input.parcel), items: { create: items } },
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
  const parcel = await prisma.shipment.findFirstOrThrow({ where: { id: shipmentId, storeId }, include: PARCEL });
  if (parcel.status !== "PENDING") return { shipmentId, awbNumber: parcel.awbNumber };
  const { order } = parcel;
  let booked: CreateShipmentResult;
  if (parcel.courierName) booked = { awbNumber: parcel.awbNumber, courierName: parcel.courierName, labelUrl: null };
  else {
    try {
      const adapter = await getStoreShippingAdapter(storeId, parcel.provider as ShippingProviderKey);
      // Another courier would not know what was asked before.
      if (adapter.providerKey !== parcel.provider) throw new CourierRefusedError("This courier is switched off. Switch it on, or send the parcel yourself.");
      booked = await adapter.createShipment(courierInput(parcel));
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
    const pickup = now.fulfilmentType === "PICKUP";
    const message = pickup ? "Your order is ready to collect." : `Packed for ${booked.courierName}${booked.awbNumber && `, tracking number ${booked.awbNumber}`}.`;
    await tx.shipmentEvent.create({ data: { shipmentId, status: "BOOKED", message } });
    await addOrderEventTx(tx, now, { type: "SHIPMENT_CREATED", message, actor, visible: true, metadata: { shipmentId, pickup } });
    await tx.order.update({ where: { id: order.id }, data: { courierName: booked.courierName, trackingNumber: booked.awbNumber } });
    await refreshFulfillmentTx(tx, order.id, actor);
    await tryIssueInvoiceTx(tx, storeId, order.id, actor);
  }, ORDER_TX);
  return { shipmentId, awbNumber: booked.awbNumber };
}

/** What the courier has to know; the address is the one of the order for both directions. */
function courierInput(parcel: Parcel): CreateShipmentInput {
  const { order } = parcel;
  const address = (order.shippingAddress ?? {}) as Record<string, string | null | undefined>;
  const suggested = suggestParcel(parcel.items.map((i) => ({ quantity: i.quantity, weightGrams: i.orderItem.product?.weightGrams ?? null, dimensionsCm: i.orderItem.product?.dimensionsCm })));
  return {
    storeId: parcel.storeId, orderId: order.id, orderNumber: order.orderNumber, shipmentId: parcel.id, customerName: address.recipientName ?? order.customerName, customerPhone: address.phone ?? order.customerPhone,
    addressLine: [address.addressLine, address.addressLine2, address.landmark].filter(Boolean).join(", "), city: address.city ?? "", state: address.state ?? "", pincode: address.pincode ?? "",
    paymentMethod: parcel.codAmountInPaise > 0 ? "COD" : "PREPAID",
    totalInPaise: parcel.codAmountInPaise || parcel.items.reduce((sum, i) => sum + i.quantity * i.orderItem.priceInPaiseSnapshot, 0),
    parcel: { ...suggested, ...(parcel.dimensionsCm as Partial<ParcelSize> | null), ...(parcel.weightGrams ? { weightGrams: parcel.weightGrams } : {}) },
    items: parcel.items.map(({ quantity, orderItem }) => ({ name: orderItem.productNameSnapshot, sku: orderItem.skuSnapshot, quantity, priceInPaise: orderItem.priceInPaiseSnapshot })),
  };
}

type ReturnMark = { returnRequestId?: string; shipment_id?: string };

/** Lets the courier collect an approved return at the customer (§8.4). */
export async function createReturnPickup(storeId: string, returnId: string, actor: Actor): Promise<{ shipmentId: string; awbNumber: string }> {
  const { providerKey, createReturn } = await getStoreShippingAdapter(storeId);
  if (!createReturn) throw new OrderError("Your courier connection cannot collect returns. Arrange the pickup yourself and press \"Pickup is arranged\".");
  const found = await prisma.returnRequest.findFirst({ where: { id: returnId, storeId }, select: { orderId: true } });
  if (!found) throw new OrderError("Return not found.");
  const shipmentId = await prisma.$transaction(async (tx) => {
    await lockOrderTx(tx, storeId, found.orderId);
    const request = await tx.returnRequest.findUniqueOrThrow({ where: { id: returnId }, include: { items: true } });
    if (request.status !== "APPROVED") throw new OrderError("Only an approved return can be collected.");
    if (await tx.shipment.count({ where: { orderId: found.orderId, direction: "REVERSE", status: "PENDING" } })) throw new OrderError("A pickup for this order is being booked. We finish it for you; please look again in a few minutes.");
    const row = await tx.shipment.create({ data: { storeId, orderId: found.orderId, provider: providerKey, direction: "REVERSE", awbNumber: "", courierName: "", rawResponse: { returnRequestId: returnId } satisfies ReturnMark, items: { create: request.items.map(({ orderItemId, quantity }) => ({ orderItemId, quantity })) } } });
    return row.id;
  }, ORDER_TX);
  return bookReturnPickup(storeId, shipmentId, actor);
}

async function bookReturnPickup(storeId: string, shipmentId: string, actor: Actor): Promise<{ shipmentId: string; awbNumber: string }> {
  const parcel = await prisma.shipment.findFirstOrThrow({ where: { id: shipmentId, storeId }, include: PARCEL });
  if (parcel.status !== "PENDING") return { shipmentId, awbNumber: parcel.awbNumber };
  const mark = (parcel.rawResponse ?? {}) as ReturnMark;
  let booked: CreateShipmentResult;
  try {
    const adapter = await getStoreShippingAdapter(storeId, parcel.provider as ShippingProviderKey);
    if (adapter.providerKey !== parcel.provider || !adapter.createReturn) throw new CourierRefusedError("This courier is switched off.");
    booked = await adapter.createReturn(courierInput(parcel), mark.shipment_id ?? null, async (id) => {
      await prisma.shipment.update({ where: { id: shipmentId }, data: { rawResponse: { ...mark, shipment_id: id } } });
    });
  } catch (err) {
    console.error(`[shipping] return pickup ${shipmentId}:`, err instanceof Error ? err.message : "unknown error");
    if (!(err instanceof CourierRefusedError)) throw new OrderError("The courier did not answer clearly. We keep asking; please do not book it again.");
    await prisma.shipment.updateMany({ where: { id: shipmentId, status: "PENDING" }, data: { status: "CANCELLED" } });
    throw new OrderError(`No pickup was booked. ${err.message}`);
  }
  const { count } = await prisma.shipment.updateMany({ where: { id: shipmentId, status: "PENDING" }, data: { status: "BOOKED", awbNumber: booked.awbNumber, courierName: booked.courierName, labelUrl: booked.labelUrl } });
  if (count > 0 && mark.returnRequestId) await moveReturn({ storeId, returnId: mark.returnRequestId, to: "PICKUP_SCHEDULED", actor, note: `${booked.courierName}, ${booked.awbNumber}.`, reverseAwb: booked.awbNumber });
  return { shipmentId, awbNumber: booked.awbNumber };
}

/** Every 5 minutes in the worker: parcels whose booking had no clear end. */
export async function finishWaitingShipments(now = new Date()): Promise<number> {
  const waiting = await prisma.shipment.findMany({ where: { status: "PENDING", createdAt: { lt: new Date(now.getTime() - 3 * 60_000) } }, orderBy: { createdAt: "asc" }, take: 100, select: { id: true, storeId: true, direction: true } });
  let done = 0;
  for (const { id, storeId, direction } of waiting) {
    await (direction === "REVERSE" ? bookReturnPickup : bookShipment)(storeId, id, SYSTEM).then(() => (done += 1), (err: unknown) => {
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
    const message = now.direction === "REVERSE" ? `Return parcel: ${(WORDS[to] ?? to).replace(/^The parcel (was |left |is )/, "$1").replace("left the shop", "collected from the customer")}` : (WORDS[to] ?? to);
    if (!input.at) await tx.shipmentEvent.create({ data: { shipmentId, status: to, message } });
    await addOrderEventTx(tx, order, { type: to === "CANCELLED" ? "SHIPMENT_CANCELLED" : "TRACKING_UPDATED", message, actor, visible: to !== "CANCELLED", metadata: { shipmentId, status: to, direction: now.direction } });
    await refreshFulfillmentTx(tx, order.id, actor);
  }, ORDER_TX);
  // The pickup did not happen: the merchant can arrange a new one (§2.6).
  const { returnRequestId } = (found.rawResponse ?? {}) as ReturnMark;
  if (found.direction === "REVERSE" && ["CANCELLED", "LOST"].includes(to) && returnRequestId) {
    await moveReturn({ storeId, returnId: returnRequestId, to: "APPROVED", actor }).catch((err: unknown) => {
      if (!(err instanceof OrderError)) throw err; // it has gone on by itself
    });
  }
}

/** A store that sends parcels itself often learns the number later, or typed it wrong. Booked couriers keep theirs. */
export async function editOwnTracking(input: { storeId: string; shipmentId: string; own: NonNullable<NewShipment["own"]>; actor: Actor }): Promise<void> {
  const { storeId, shipmentId, own, actor } = input;
  const found = await prisma.shipment.findFirst({ where: { id: shipmentId, storeId }, select: { orderId: true } });
  if (!found) throw new OrderError("Parcel not found.");
  await prisma.$transaction(async (tx) => {
    const order = await lockOrderTx(tx, storeId, found.orderId);
    const now = await tx.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    if (now.provider !== "SELF_SHIP" || now.direction !== "FORWARD") throw new OrderError("The courier gave this parcel its number. It cannot be changed here.");
    if (["PENDING", "DELIVERED", "RTO_DELIVERED", "CANCELLED", "LOST"].includes(now.status)) throw new OrderError("This parcel is finished, so its tracking cannot be changed any more.");
    if (now.courierName === own.courierName && now.awbNumber === own.trackingNumber && now.trackingUrl === own.trackingUrl) return;
    await tx.shipment.update({ where: { id: shipmentId }, data: { courierName: own.courierName, awbNumber: own.trackingNumber, trackingUrl: own.trackingUrl } });
    await tx.order.update({ where: { id: order.id }, data: { courierName: own.courierName, trackingNumber: own.trackingNumber } });
    const message = `Tracking changed: ${own.courierName}${own.trackingNumber && `, tracking number ${own.trackingNumber}`}.`;
    await addOrderEventTx(tx, order, { type: "TRACKING_EDITED", message, actor, visible: true, metadata: { shipmentId } });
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
