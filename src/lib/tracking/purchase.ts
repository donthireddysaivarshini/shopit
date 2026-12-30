import { cookies } from "next/headers";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import type { TrackEvent } from "./events";
import { CONSENT_COOKIE } from "./providers";

/** The answer of the shopper to the cookie question, kept with the order. */
export async function readAttribution(): Promise<{ consent: "yes" | "no" | null }> {
  const value = (await cookies()).get(CONSENT_COOKIE)?.value;
  return { consent: value === "yes" || value === "no" ? value : null };
}

const HOURS_72 = 72 * 3_600_000;
const CONFIRMED = Prisma.sql`('PAID', 'CONFIRMED', 'READY_TO_SHIP', 'SHIPPED', 'DELIVERED')`;

/** Gives the purchase to the browser once in the life of an order, whatever is reloaded or opened again (IN-25). */
export async function takePurchaseEvent(storeId: string, orderId: string, now = new Date()): Promise<TrackEvent | null> {
  const taken = await prisma.$executeRaw`
    UPDATE "Order" SET attribution = COALESCE(attribution, '{}'::jsonb) || jsonb_build_object('browserPurchaseAt', ${now.toISOString()}::text)
    WHERE id = ${orderId} AND "storeId" = ${storeId} AND status::text IN ${CONFIRMED} AND "placedAt" > ${new Date(now.getTime() - HOURS_72)} AND source = 'STOREFRONT' AND NOT (COALESCE(attribution, '{}'::jsonb) ? 'browserPurchaseAt')`;
  if (taken !== 1) return null;
  const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { product: { select: { brand: true, category: { select: { name: true } } } } } } } });
  return {
    type: "order_placed", orderNumber: o.orderNumber, eventId: `purchase:${o.id}`, valueInPaise: o.totalInPaise, taxInPaise: o.taxInPaise ?? 0, shippingInPaise: o.shippingInPaise + o.codFeeInPaise, coupon: o.discountCode,
    items: o.items.map((i) => ({ id: i.variantId ?? i.productId ?? i.id, name: i.productNameSnapshot, variant: i.variantLabelSnapshot, brand: i.product?.brand, category: i.product?.category?.name, priceInPaise: i.priceInPaiseSnapshot, quantity: i.quantity })),
  };
}
