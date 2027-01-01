import { prisma } from "@/lib/db";
import { isLiveShipment, orderPath, pathTimes, shopperStatus } from "@/lib/orders/states";

/** What anybody with the order number and the matching contact may see: no address, no price (SF-TRK-03). */
export type TrackingView = {
  orderNumber: string; placedAt: string; status: string;
  items: { name: string; quantity: number }[];
  parcels: { id: string; courierName: string; trackingNumber: string; trackingUrl: string | null; items: string; events: { message: string; location: string | null; at: string }[] }[];
  steps: { message: string; at: string }[];
  /** How far the order is; null when it was stopped. */
  path: { name: string; state: "done" | "now" | "later"; at: string | null }[] | null;
};

export async function loadTracking(storeId: string, orderId: string): Promise<TrackingView> {
  const found = await prisma.order.findFirstOrThrow({
    where: { id: orderId, storeId },
    include: { items: true, events: { where: { isCustomerVisible: true }, orderBy: { createdAt: "desc" } }, shipments: { include: { items: true, events: { orderBy: { occurredAt: "desc" } } }, orderBy: { createdAt: "asc" } } },
  });
  // Staff orders have no visible first event, but their steps have times as well.
  const order = { ...found, history: await prisma.orderEvent.findMany({ where: { orderId, storeId, toStatus: { not: null } }, select: { toStatus: true, createdAt: true } }) };
  const { steps: names, at } = orderPath(order);
  const times = pathTimes(order, order.history);
  const name = (i: { productNameSnapshot: string; variantLabelSnapshot: string | null }) => (i.variantLabelSnapshot ? `${i.productNameSnapshot} (${i.variantLabelSnapshot})` : i.productNameSnapshot);
  return {
    orderNumber: order.orderNumber, placedAt: order.placedAt.toISOString(), status: shopperStatus(order),
    items: order.items.map((i) => ({ name: name(i), quantity: i.quantity })),
    parcels: order.shipments.filter((s) => isLiveShipment(s) && s.status !== "PENDING").map((s) => ({
      id: s.id, courierName: s.courierName, trackingNumber: s.awbNumber, trackingUrl: s.trackingUrl,
      items: s.items.map((p) => `${p.quantity} × ${name(order.items.find((i) => i.id === p.orderItemId)!)}`).join(", "),
      events: s.events.map((e) => ({ message: e.message, location: e.location, at: e.occurredAt.toISOString() })),
    })),
    path: at === null ? null : names.map((stepName, i) => ({ name: stepName, state: i < at || at === names.length - 1 ? "done" : i === at ? "now" : "later", at: i <= at ? (times[i]?.toISOString() ?? null) : null })),
    steps: order.events.map((e) => ({ message: e.message, at: e.createdAt.toISOString() })),
  };
}
