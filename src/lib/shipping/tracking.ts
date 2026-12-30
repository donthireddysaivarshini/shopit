import { prisma } from "@/lib/db";
import { OrderError } from "@/lib/orders/service";
import { moveShipment } from "@/lib/orders/shipments";
import { canTransitionShipmentStatus, type ShipmentStatus } from "@/lib/orders/states";
import { getStoreShippingAdapter } from "@/lib/shipping/registry";
import type { ShippingProviderKey } from "@/lib/shipping/types";

/** Couriers we can ask. The other parcels are reported by the store. */
export const TRACKED_PROVIDERS = ["SHIPROCKET"];
const DAY = 24 * 3_600_000;
/** Older parcels are not asked for any more (§8.1). */
const GIVE_UP_DAYS = 45;
/** Hours between two questions. */
const EVERY: Partial<Record<ShipmentStatus, number>> = { BOOKED: 6, PICKUP_SCHEDULED: 6, PICKED_UP: 4, IN_TRANSIT: 4, OUT_FOR_DELIVERY: 1, UNDELIVERED: 6, RTO_INITIATED: 6 };

/**
 * Asks the courier about one parcel and lets the order follow. Polling is the truth; a message from
 * the courier only makes us ask earlier (SH-04, AC-SHIP-03, 04). False: there was no answer.
 */
export async function syncShipment(shipmentId: string): Promise<boolean> {
  const parcel = await prisma.shipment.findUnique({ where: { id: shipmentId } });
  if (!parcel?.awbNumber || !TRACKED_PROVIDERS.includes(parcel.provider) || !(parcel.status in EVERY)) return true;
  try {
    const adapter = await getStoreShippingAdapter(parcel.storeId, parcel.provider as ShippingProviderKey);
    if (adapter.providerKey !== parcel.provider) return false; // switched off
    const { status, events } = await adapter.track(parcel.awbNumber);
    await prisma.shipmentEvent.createMany({ data: events.map((e) => ({ shipmentId, status: e.status ?? "INFO", message: e.message, location: e.location, occurredAt: e.at, providerStatusCode: e.code })), skipDuplicates: true });
    // Old news is kept above but never moves a parcel back.
    if (status && status !== parcel.status && canTransitionShipmentStatus(parcel.status, status)) {
      const at = events.findLast((e) => e.status === status)?.at ?? new Date();
      await moveShipment({ storeId: parcel.storeId, shipmentId, to: status, actor: { type: "WEBHOOK" }, at }).catch((err: unknown) => {
        if (!(err instanceof OrderError)) throw err; // somebody else was faster
      });
    }
    return true;
  } catch (err) {
    console.error(`[shipping] tracking of parcel ${shipmentId}:`, err instanceof Error ? err.message : "unknown error");
    return false;
  }
}

/** Every hour in the worker; each state has its own rhythm. After several silent answers the rest waits for the next hour. */
export async function syncDueShipments(now = new Date()): Promise<{ asked: number; silent: number }> {
  const hour = Math.floor(now.getTime() / 3_600_000);
  const due = (Object.entries(EVERY) as [ShipmentStatus, number][]).filter(([, every]) => hour % every === 0).map(([status]) => status);
  let [asked, silent, last] = [0, 0, ""];
  while (silent < 5) {
    const parcels = await prisma.shipment.findMany({ where: { status: { in: due }, provider: { in: TRACKED_PROVIDERS }, createdAt: { gt: new Date(now.getTime() - GIVE_UP_DAYS * DAY) }, id: { gt: last } }, orderBy: { id: "asc" }, take: 200, select: { id: true } });
    for (const { id } of parcels) {
      if (silent >= 5) break;
      asked += 1;
      if (!(await syncShipment(id))) silent += 1;
    }
    if (parcels.length < 200) break;
    last = parcels[parcels.length - 1].id;
  }
  return { asked, silent };
}
