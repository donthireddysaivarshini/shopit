import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";

/**
 * Visits of a store, counted by the store itself (ANA-03). The cookie is a random number that ends with
 * the browser session; it holds nothing about the person and is never sent to anybody else.
 */
const COOKIE = "shop_visit";
export type VisitEvent = "PAGE_VIEW" | "PRODUCT_VIEW" | "ADD_TO_CART" | "CHECKOUT_START";

export async function recordVisit(storeId: string, eventType: VisitEvent, productId?: string): Promise<void> {
  try {
    const jar = await cookies();
    let sessionId = jar.get(COOKIE)?.value ?? "";
    if (!/^[0-9a-f-]{36}$/.test(sessionId)) {
      sessionId = randomUUID();
      jar.set(COOKIE, sessionId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
    }
    await prisma.analyticsEvent.create({ data: { storeId, eventType, sessionId, productId } });
  } catch (err) {
    // Counting never stands in the way of shopping.
    console.error("[visits] not counted:", err instanceof Error ? err.message : "unknown error");
  }
}
