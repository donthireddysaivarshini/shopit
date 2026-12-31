import { prisma } from "@/lib/db";
import type { OrderingSettings } from "@/lib/ordering/hours";
import { isValidIndianPincode } from "@/lib/shipping/guards";
import { getStoreShippingAdapter } from "@/lib/shipping/registry";
import { BAD_PINCODE, PINCODE_UNKNOWN, type ServiceabilityResult } from "@/lib/shipping/types";

/** Couriers that can say where they deliver. Every other store delivers where it says itself. */
const ANSWERING = ["SHIPROCKET", "MOCK"];
const KEEP_MS = 12 * 3_600_000;
const MAX_KEPT = 5000;
const kept = new Map<string, { until: number; answer: ServiceabilityResult }>();

/** Whether the page can offer the check: only with a courier that knows (FASHION_TEMPLATE §7), or the list of a kitchen. */
export async function canCheckDelivery(storeId: string, ordering: OrderingSettings): Promise<boolean> {
  if (ordering.mode === "FRESH") return ordering.delivery && ordering.pincodes.length > 0;
  return (await courierOf(storeId)) !== null;
}

const courierOf = (storeId: string) =>
  prisma.merchantIntegration.findFirst({
    where: { storeId, category: "SHIPPING", isEnabled: true, provider: { in: process.env.NODE_ENV === "production" ? ANSWERING.filter((p) => p !== "MOCK") : ANSWERING } }, orderBy: { updatedAt: "desc" }, select: { provider: true, updatedAt: true },
  });

/**
 * "Do you deliver here?" for product page, checkout and the order itself (SHIPPING §3). Clear answers
 * are kept for 12 hours; "don't know" is never kept and never stops an order.
 */
export async function deliveryTo(storeId: string, pincode: string, ordering: OrderingSettings): Promise<ServiceabilityResult> {
  if (!isValidIndianPincode(pincode)) return BAD_PINCODE;
  // Hot food is brought by the kitchen itself, so its own list decides.
  if (ordering.mode === "FRESH") {
    return ordering.pincodes.length === 0 || ordering.pincodes.includes(pincode)
      ? { state: "YES", codAvailable: true, estimatedDays: null, message: "We deliver here." }
      : { state: "NO", codAvailable: false, estimatedDays: null, message: `We don't deliver to ${pincode} yet.${ordering.pickup ? " You can collect your order." : ""}` };
  }
  const courier = await courierOf(storeId);
  if (!courier) return { state: "YES", codAvailable: true, estimatedDays: null, message: "Delivery available." };
  // A changed connection has another key, so its old answers are not used.
  const key = [storeId, courier.provider, courier.updatedAt.getTime(), pincode].join(":");
  const known = kept.get(key);
  if (known && known.until > Date.now()) return known.answer;
  const answer = await getStoreShippingAdapter(storeId, courier.provider as "SHIPROCKET" | "MOCK").then((a) => a.checkServiceability(pincode)).catch(() => PINCODE_UNKNOWN);
  if (answer.state !== "UNKNOWN") {
    if (kept.size >= MAX_KEPT) kept.clear();
    kept.set(key, { until: Date.now() + KEEP_MS, answer });
  }
  return answer;
}
