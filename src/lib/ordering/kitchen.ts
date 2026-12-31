import type { Prisma } from "@/generated/prisma/client";
import { readChosen, type ChosenOption } from "@/lib/catalog/choices";
import { prisma } from "@/lib/db";
import { receivingText } from "@/lib/ordering/hours";
import { confirmOrder, OrderError, type Actor } from "@/lib/orders/service";
import { createShipment, moveShipment } from "@/lib/orders/shipments";
import { isLiveShipment } from "@/lib/orders/states";

const include = { items: { orderBy: { id: "asc" } }, shipments: { orderBy: { createdAt: "asc" } } } satisfies Prisma.OrderInclude;

export type KitchenTicket = {
  id: string; orderNumber: string; customerName: string; phone: string; placedAt: string; receiving: string; pickup: boolean;
  /** When it should be ready; null: as soon as possible. */
  dueAt: string | null; note: string | null; toPay: boolean;
  column: "NEW" | "READY" | "ON_THE_WAY";
  items: { id: string; quantity: number; name: string; variant: string; chosen: ChosenOption[]; note: string | null }[];
};

/** Paid or cash orders that are not finished, the most urgent first. */
export async function loadKitchen(storeId: string): Promise<KitchenTicket[]> {
  const orders = await prisma.order.findMany({ where: { storeId, status: { in: ["PAID", "CONFIRMED", "READY_TO_SHIP", "SHIPPED"] }, placedAt: { gt: new Date(Date.now() - 14 * 86_400_000) } }, include, orderBy: { placedAt: "asc" }, take: 200 });
  const urgency = (o: (typeof orders)[number]) => (o.scheduledFor ?? o.placedAt).getTime();
  return orders.sort((a, b) => urgency(a) - urgency(b)).map((o) => ({
    id: o.id, orderNumber: o.orderNumber, customerName: o.customerName, phone: o.customerPhone, placedAt: o.placedAt.toISOString(), pickup: o.fulfilmentType === "PICKUP",
    receiving: receivingText(o) || "Delivery as soon as possible", dueAt: o.scheduledFor?.toISOString() ?? null, note: o.customerNote, toPay: o.paymentStatus === "COD_PENDING",
    column: o.status === "SHIPPED" ? "ON_THE_WAY" : o.status === "READY_TO_SHIP" ? "READY" : "NEW",
    items: o.items.map((i) => ({
      id: i.id, quantity: i.quantity, name: i.productNameSnapshot, chosen: readChosen(i.modifiersSnapshot), note: i.note,
      variant: Object.values((i.optionValuesSnapshot ?? {}) as Record<string, string>).join(" / "),
    })),
  }));
}

/**
 * The steps of a kitchen are the steps of a parcel the shop brings itself. So stock, emails, cash and
 * reports work as for every other order.
 */
export async function moveKitchenOrder({ storeId, orderId, step, userId }: { storeId: string; orderId: string; step: "READY" | "ON_THE_WAY" | "DONE"; userId: string }): Promise<void> {
  const actor: Actor = { type: "STAFF", userId };
  const find = () => prisma.order.findFirst({ where: { id: orderId, storeId }, include });
  let order = await find();
  if (!order) throw new OrderError("Order not found.");
  const parcelOf = (o: NonNullable<typeof order>) => o.shipments.find((s) => isLiveShipment(s) && s.status !== "PENDING");
  if (step === "ON_THE_WAY" && order.fulfilmentType === "PICKUP") throw new OrderError("The customer collects this order.");
  if (step === "READY" && parcelOf(order)) return; // two people pressed the same button
  if (!parcelOf(order)) {
    if (order.status === "PAID") await confirmOrder(storeId, orderId, actor);
    await createShipment({ storeId, orderId, actor, own: { courierName: order.fulfilmentType === "PICKUP" ? "Pickup" : "Own delivery", trackingNumber: "", trackingUrl: null } });
    order = (await find())!;
  }
  const parcel = parcelOf(order);
  if (step === "READY" || !parcel) return;
  const to = step === "DONE" ? "DELIVERED" : "OUT_FOR_DELIVERY";
  if (parcel.status !== to) await moveShipment({ storeId, shipmentId: parcel.id, to, actor });
}
