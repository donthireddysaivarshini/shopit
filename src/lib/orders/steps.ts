import { prisma } from "@/lib/db";
import { cancelOrder, type CancelResult } from "@/lib/orders/cancel";
import { confirmOrder, OrderError, startProcessing, type Actor } from "@/lib/orders/service";
import { createShipment, moveShipment } from "@/lib/orders/shipments";
import { isLiveShipment, merchantStatus, possibleSteps, stepWords, type OrderStep } from "@/lib/orders/states";
import { TRACKED_PROVIDERS } from "@/lib/shipping/tracking";

export type StepInput = {
  storeId: string; orderId: string; to: OrderStep; actor: Actor;
  /** What the person saw. Another state now means that somebody else was faster. */
  seen: string;
  own: { courierName: string; trackingNumber: string; trackingUrl: string | null };
  cancel?: { reason: string; restock: boolean; refund: "NONE" | "FULL" };
};

/**
 * "Change status" of the order list and the order page. It only calls the services that do the work, so
 * parcels, stock, invoices, cash, emails and history are the same as with the single buttons.
 */
export async function changeOrderStep(input: StepInput): Promise<CancelResult | null> {
  const { storeId, orderId, to, actor } = input;
  const order = await prisma.order.findFirst({ where: { id: orderId, storeId }, include: { shipments: true } });
  if (!order) throw new OrderError("Order not found.");
  if (merchantStatus(order) !== input.seen) throw new OrderError(`Somebody else changed this order: it is "${merchantStatus(order)}" now. Please look again.`);
  if (!possibleSteps(order, order.shipments, TRACKED_PROVIDERS).includes(to)) throw new OrderError(`An order that is "${merchantStatus(order)}" cannot become "${stepWords(order.fulfilmentType === "PICKUP")[to]}" here.`);

  switch (to) {
    case "CONFIRMED": await confirmOrder(storeId, orderId, actor); return null;
    case "PROCESSING": await startProcessing(storeId, orderId, actor); return null;
    case "CANCELLED": {
      if (!input.cancel) throw new OrderError("Write why the order is cancelled.");
      return cancelOrder({ storeId, orderId, actor, ...input.cancel });
    }
    default: {
      const parcel = order.shipments.find(isLiveShipment);
      const shipmentId = parcel?.id ?? (await createShipment({ storeId, orderId, actor, own: input.own })).shipmentId;
      if (to !== "PACKED") await moveShipment({ storeId, shipmentId, to: to === "SHIPPED" ? "PICKED_UP" : "DELIVERED", actor });
      return null;
    }
  }
}
