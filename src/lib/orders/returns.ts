import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { refundableLines } from "@/lib/gst/invoices";
import { moveStockTx } from "@/lib/inventory";
import { itemsValue, type ReturnedPieces } from "@/lib/orders/refund-lines";
import { addOrderEventTx, lockOrderTx, ORDER_TX, OrderError, refreshFulfillmentTx, setOrderStatusTx, settleReturnsTx, type Actor } from "@/lib/orders/service";
import { canTransitionReturn, piecesSent, type ReturnStatus } from "@/lib/orders/states";
import { isOnline } from "@/lib/payments/attempts";
import { refundOrder, type RefundView } from "@/lib/payments/refunds";
import { termsOf } from "@/lib/orders/return-terms";
import { readReturnSettings } from "@/lib/store-settings";

const DAY = 24 * 3_600_000;

export const RETURN_REASONS = ["Size or fit", "Damaged or defective", "Wrong item received", "Not as described", "Changed my mind", "Other"] as const;
export const REASONS_WITH_PHOTO: readonly string[] = ["Damaged or defective", "Wrong item received"];

const withParts = { items: { orderBy: { id: "asc" as const } }, shipments: { include: { items: true } }, returnRequests: { include: { items: true } } };
type OrderParts = Prisma.OrderGetPayload<{ include: typeof withParts }>;

export type ReturnableLine = { orderItemId: string; name: string; quantity: number; until: Date; /** What can be asked for now. */ canReturn: boolean; canExchange: boolean };
export type Returnable = { lines: ReturnableLine[]; /** The last day that has passed, when nothing is left for that reason. */ closedOn: Date | null };

/** Delivered, inside the days agreed for this order, and not returned or asked for already (SF-RET-02). */
export function returnableLines(order: OrderParts, storeSettings: unknown, now = new Date()): Returnable {
  const rules = readReturnSettings(storeSettings);
  if (!["DELIVERED", "RETURN_REQUESTED"].includes(order.status)) return { lines: [], closedOn: null };
  const asked = order.returnRequests.filter((r) => r.status !== "REJECTED").flatMap((r) => r.items);
  let closedOn: Date | null = null;
  const lines = order.items.flatMap((item): ReturnableLine[] => {
    const parcels = order.shipments.filter((s) => s.status === "DELIVERED" && s.direction === "FORWARD" && s.deliveredAt && s.items.some((i) => i.orderItemId === item.id));
    const { returnDays, exchangeDays } = termsOf(item, rules);
    const longest = Math.max(returnDays ?? 0, exchangeDays ?? 0);
    if (longest === 0) return [];
    const until = (deliveredAt: Date, days = longest) => new Date(deliveredAt.getTime() + days * DAY);
    const open = parcels.filter((s) => until(s.deliveredAt!) >= now);
    if (open.length === 0) {
      for (const s of parcels) if (!closedOn || until(s.deliveredAt!) > closedOn) closedOn = until(s.deliveredAt!);
      return [];
    }
    const used = asked.reduce((sum, i) => sum + (i.orderItemId === item.id ? i.quantity : 0), 0);
    const quantity = Math.min(piecesSent({ shipments: open }, item.id, "DELIVERED"), item.quantity - used);
    const name = item.variantLabelSnapshot ? `${item.productNameSnapshot} (${item.variantLabelSnapshot})` : item.productNameSnapshot;
    return quantity > 0 ? [{ orderItemId: item.id, name, quantity, until: new Date(Math.min(...open.map((s) => until(s.deliveredAt!).getTime()))),
      canReturn: returnDays !== null && open.every((s) => until(s.deliveredAt!, returnDays) >= now), canExchange: exchangeDays !== null && open.every((s) => until(s.deliveredAt!, exchangeDays) >= now) }] : [];
  });
  return { lines, closedOn: lines.length === 0 ? closedOn : null };
}

export const loadReturnable = async (storeId: string, orderId: string, storeSettings: unknown): Promise<Returnable> => {
  const order = await prisma.order.findFirst({ where: { id: orderId, storeId }, include: withParts });
  return order ? returnableLines(order, storeSettings) : { lines: [], closedOn: null };
};

/** One request for chosen pieces. The rules are checked here again, whatever the page showed. */
export async function requestReturn(input: { storeId: string; storeSettings: unknown; orderId: string; items: ReturnedPieces; type: "RETURN" | "EXCHANGE"; reason: string; note: string | null; photoIds: string[]; actor: Actor }): Promise<string> {
  const { storeId, orderId, items, type } = input;
  return prisma.$transaction(async (tx) => {
    const locked = await lockOrderTx(tx, storeId, orderId);
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: withParts });
    const { lines, closedOn } = returnableLines(order, input.storeSettings);
    if (closedOn) throw new OrderError(`The time for a return ended on ${closedOn.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" })}.`);
    if (lines.length === 0) throw new OrderError("Nothing in this order can be returned now.");
    if (items.length === 0 || new Set(items.map((i) => i.orderItemId)).size !== items.length || items.some((i) => i.quantity < 1 || i.quantity > (lines.find((l) => l.orderItemId === i.orderItemId)?.quantity ?? 0))) throw new OrderError("Choose the items and how many of them you want to return.");
    const wanted = lines.filter((l) => items.some((i) => i.orderItemId === l.orderItemId));
    const refused = wanted.find((l) => (type === "EXCHANGE" ? !l.canExchange : !l.canReturn));
    if (refused && type === "EXCHANGE") throw new OrderError(lines.some((l) => l.canExchange) ? `${refused.name} cannot be exchanged.` : "This store does not offer exchanges. Please choose a refund.");
    if (refused) throw new OrderError(lines.some((l) => l.canReturn) ? `${refused.name} cannot be returned.` : "This store does not take returns. You can ask for an exchange.");
    const photos = input.photoIds.length > 0 ? await tx.mediaAsset.findMany({ where: { id: { in: input.photoIds }, storeId, folder: "returns", uploadedByUserId: null }, select: { id: true } }) : [];
    if (photos.length !== new Set(input.photoIds).size) throw new OrderError("A photo could not be found. Please add it again.");
    const value = itemsValue(await refundableLines(tx, storeId, orderId), items);
    const created = await tx.returnRequest.create({
      data: { storeId, orderId, customerPhone: order.customerPhone, customerId: order.customerId, type, resolution: type === "EXCHANGE" ? "EXCHANGE" : "REFUND", reason: input.reason, notes: input.note, photos: photos.map((p) => p.id), refundAmountInPaise: type === "EXCHANGE" ? 0 : value, items: { create: items } },
    });
    if (locked.status === "DELIVERED") await setOrderStatusTx(tx, locked, "RETURN_REQUESTED", { actor: input.actor, message: `${type === "EXCHANGE" ? "Exchange" : "Return"} requested: ${input.reason}.`, type: "RETURN_REQUESTED", metadata: { returnRequestId: created.id } });
    else await addOrderEventTx(tx, order, { type: "RETURN_REQUESTED", message: `Another ${type === "EXCHANGE" ? "exchange" : "return"} requested: ${input.reason}.`, actor: input.actor, visible: true, metadata: { returnRequestId: created.id } });
    return created.id;
  }, ORDER_TX);
}

const RETURN_WORDS: Record<ReturnStatus, string> = { REQUESTED: "Return requested.", APPROVED: "Return approved.", PICKUP_SCHEDULED: "Pickup of the return arranged.", RECEIVED: "The returned items arrived at the store.", REFUNDED: "The money for the return was sent back.", REJECTED: "The return was declined." };

export type ReturnMove = {
  storeId: string; returnId: string; to: Exclude<ReturnStatus, "REQUESTED" | "REFUNDED">; actor: Actor; note?: string;
  /** Pieces that can be sold again; the others are damaged and stay out of stock (AC-RET-02). */
  sellable?: ReturnedPieces;
  reverseAwb?: string;
};

export async function moveReturn(input: ReturnMove): Promise<void> {
  const { storeId, returnId, to, actor } = input;
  const found = await prisma.returnRequest.findFirst({ where: { id: returnId, storeId }, select: { orderId: true } });
  if (!found) throw new OrderError("Return not found.");
  await prisma.$transaction(async (tx) => {
    const order = await lockOrderTx(tx, storeId, found.orderId);
    const request = await tx.returnRequest.findUniqueOrThrow({ where: { id: returnId }, include: { items: { include: { orderItem: true } } } });
    if (request.resolvedAt || !canTransitionReturn(request.status, to)) throw new OrderError("This step is not possible for the return any more. Please reload the page.");
    if (to === "REJECTED" && !input.note) throw new OrderError("Write the reason. The customer sees it.");
    let restocked = 0;
    if (to === "RECEIVED") {
      const sellable = input.sellable ?? [];
      if (sellable.some((s) => s.quantity < 0 || s.quantity > (request.items.find((i) => i.orderItemId === s.orderItemId)?.quantity ?? 0))) throw new OrderError("More pieces are marked as sellable than came back.");
      for (const { orderItem, quantity } of [...request.items].sort((a, b) => `${a.orderItem.productId}:${a.orderItem.variantId}`.localeCompare(`${b.orderItem.productId}:${b.orderItem.variantId}`))) {
        await tx.orderItem.update({ where: { id: orderItem.id }, data: { returnedQuantity: { increment: quantity } } });
        const good = sellable.find((s) => s.orderItemId === orderItem.id)?.quantity ?? 0;
        if (good === 0 || !orderItem.productId) continue;
        const product = await tx.product.findFirst({ where: { id: orderItem.productId, storeId }, select: { trackInventory: true } });
        // The variant may be gone; then there is no stock number to raise.
        const variantExists = !orderItem.variantId || (await tx.productVariant.count({ where: { id: orderItem.variantId, productId: orderItem.productId } })) > 0;
        if (!product?.trackInventory || !variantExists) continue;
        await moveStockTx(tx, { storeId, productId: orderItem.productId, variantId: orderItem.variantId, delta: good, reason: "RETURN_RESTOCKED", reference: { type: "RETURN", id: returnId }, actorUserId: actor.userId });
        restocked += good;
      }
    }
    if (to === "REJECTED" && request.status === "RECEIVED") {
      if (await tx.stockMovement.count({ where: { storeId, referenceType: "RETURN", referenceId: returnId } })) throw new OrderError("Pieces of this return are back in stock, so it cannot be declined.");
      if (await tx.refund.count({ where: { returnRequestId: returnId, status: { in: ["PENDING", "PROCESSED"] } } })) throw new OrderError("There is a refund for this return, so it cannot be declined.");
      for (const i of request.items) await tx.orderItem.update({ where: { id: i.orderItemId }, data: { returnedQuantity: { decrement: i.quantity } } });
    }
    await tx.returnRequest.update({ where: { id: returnId }, data: { status: to, ...(input.reverseAwb !== undefined ? { reverseAwb: input.reverseAwb } : {}), ...(to === "REJECTED" ? { resolvedAt: new Date() } : {}) } });
    await addOrderEventTx(tx, order, { type: "RETURN_UPDATED", message: `${RETURN_WORDS[to]}${input.note ? ` ${input.note}` : ""}`, actor, visible: true, metadata: { returnRequestId: returnId, status: to, sellable: input.sellable ?? [] } });
    if (restocked > 0) await addOrderEventTx(tx, order, { type: "INVENTORY_RESTOCKED", message: `${restocked} returned piece(s) back in stock.`, actor });
    await refreshFulfillmentTx(tx, order.id, actor);
    await settleReturnsTx(tx, storeId, order.id, actor);
  }, ORDER_TX);
}

/** The replacement was sent as a new order for ₹0; no money moves (§6 j). */
export async function resolveExchange(storeId: string, returnId: string, actor: Actor): Promise<void> {
  const found = await prisma.returnRequest.findFirst({ where: { id: returnId, storeId }, select: { orderId: true } });
  if (!found) throw new OrderError("Return not found.");
  await prisma.$transaction(async (tx) => {
    const order = await lockOrderTx(tx, storeId, found.orderId);
    const { count } = await tx.returnRequest.updateMany({ where: { id: returnId, status: "RECEIVED", resolution: "EXCHANGE", resolvedAt: null }, data: { resolvedAt: new Date() } });
    if (count === 0) throw new OrderError("Mark the items as received first.");
    await addOrderEventTx(tx, order, { type: "RETURN_UPDATED", message: "The exchange is done.", actor, visible: true, metadata: { returnRequestId: returnId } });
    await settleReturnsTx(tx, storeId, order.id, actor);
  }, ORDER_TX);
}

/** The return becomes "refunded" by itself when the money really went back (PO-STAT-09). */
export async function refundReturn(input: { storeId: string; returnId: string; amountInPaise: number; manualReference?: string; actorUserId: string }): Promise<RefundView> {
  const { storeId, returnId } = input;
  const request = await prisma.returnRequest.findFirst({ where: { id: returnId, storeId }, include: { items: true, order: { select: { paymentMethod: true } } } });
  if (!request) throw new OrderError("Return not found.");
  if (request.status !== "RECEIVED" || request.resolvedAt) throw new OrderError("Mark the items as received first.");
  if (!input.manualReference && !isOnline(request.order.paymentMethod)) throw new OrderError("This order was not paid online. Send the money back yourself and enter the bank or UPI reference.");
  // After a refused refund the next click is a new refund; while one is open it stays the same one.
  const refused = await prisma.refund.count({ where: { returnRequestId: returnId, status: "FAILED" } });
  return refundOrder({
    storeId, orderId: request.orderId, returnRequestId: returnId, amountInPaise: input.amountInPaise, items: request.items.map(({ orderItemId, quantity }) => ({ orderItemId, quantity })),
    reason: `Return: ${request.reason}`.slice(0, 300), method: input.manualReference ? "MANUAL" : "GATEWAY", manualReference: input.manualReference, key: `return_${returnId}_${refused}`, actorUserId: input.actorUserId,
  });
}
