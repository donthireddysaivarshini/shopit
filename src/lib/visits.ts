import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { getClientAddress } from "@/lib/client-limit";
import { prisma } from "@/lib/db";
import { deriveShopperKey } from "@/lib/shopper-auth";

/**
 * Visits of a store, counted by the store itself (ANA-03), without any cookie. What tells two visitors
 * apart is a keyed fingerprint of address and browser that is different in every store and on every day.
 * It cannot be turned back into a person, and nobody can be followed to the next day.
 */
export type VisitEvent = "PAGE_VIEW" | "PRODUCT_VIEW" | "ADD_TO_CART" | "CHECKOUT_START";

export async function recordVisit(storeId: string, eventType: VisitEvent, productId?: string): Promise<void> {
  try {
    const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
    const who = [day, storeId, (await getClientAddress()) ?? "", (await headers()).get("user-agent") ?? ""].join("|");
    const sessionId = createHmac("sha256", deriveShopperKey("shopit-visit-v1")).update(who).digest("hex").slice(0, 32);
    await prisma.analyticsEvent.create({ data: { storeId, eventType, sessionId, productId } });
  } catch (err) {
    // Counting never stands in the way of shopping.
    console.error("[visits] not counted:", err instanceof Error ? err.message : "unknown error");
  }
}
