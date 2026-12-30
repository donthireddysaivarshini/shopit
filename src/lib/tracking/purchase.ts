import { cookies, headers } from "next/headers";
import { Prisma } from "@/generated/prisma/client";
import { getClientAddress } from "@/lib/client-limit";
import { prisma } from "@/lib/db";
import type { TrackEvent } from "./events";
import { loadTags } from "./load";
import { CONSENT_COOKIE } from "./providers";

/** What an order remembers for reporting it. "sent:", "try:" and "browser:" with the name of the service are added later. */
export type Attribution = { consent?: "yes" | "no" | null; gaClient?: string; gaSession?: string; fbp?: string; fbc?: string; address?: string; agent?: string };

/** The answer to the cookie question, and only with a yes (or where the store does not ask) the ids the services set themselves. */
export async function readAttribution(store: { id: string; settings: unknown }): Promise<Attribution> {
  const jar = await cookies();
  const value = jar.get(CONSENT_COOKIE)?.value;
  const consent = value === "yes" || value === "no" ? value : null;
  const tags = await loadTags(store);
  if (!tags || consent === "no" || (tags.needsConsent && consent !== "yes")) return { consent };
  const read = (name: string, pattern: RegExp) => jar.get(name)?.value.match(pattern)?.[1];
  const facts: Attribution = { consent };
  if (tags.ids.GA4) {
    facts.gaClient = read("_ga", /^GA\d\.\d\.(\d{1,20}\.\d{1,20})$/);
    facts.gaSession = read(`_ga_${tags.ids.GA4.slice(2)}`, /^GS\d\.\d\.s?(\d{5,15})/);
  }
  const forMeta = tags.ids.META_PIXEL && (await prisma.merchantIntegration.count({ where: { storeId: store.id, provider: "META_PIXEL", credentialsEnc: { not: "" } } })) > 0;
  if (forMeta) {
    Object.assign(facts, { fbp: read("_fbp", /^(fb\.\d\.\d{1,20}\.\d{1,20})$/), fbc: read("_fbc", /^(fb\.\d\.\d{1,20}\.[\w-]{1,400})$/), address: (await getClientAddress()) ?? undefined, agent: (await headers()).get("user-agent")?.slice(0, 400) });
  }
  return Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined)) as Attribution;
}

const HOURS_72 = 72 * 3_600_000;
export const CONFIRMED = Prisma.sql`('PAID', 'CONFIRMED', 'READY_TO_SHIP', 'SHIPPED', 'DELIVERED')`;

/** Gives the purchase to the browser once in the life of an order, whatever is reloaded or opened again (IN-25). */
export async function takePurchaseEvent(storeId: string, orderId: string, serverGa4 = false, now = new Date()): Promise<TrackEvent | null> {
  const taken = await prisma.$executeRaw`
    UPDATE "Order" SET attribution = COALESCE(attribution, '{}'::jsonb) || jsonb_build_object('browserPurchaseAt', ${now.toISOString()}::text) || ${serverGa4 ? "{}" : '{"browser:GA4":true}'}::jsonb
    WHERE id = ${orderId} AND "storeId" = ${storeId} AND status::text IN ${CONFIRMED} AND "placedAt" > ${new Date(now.getTime() - HOURS_72)} AND source = 'STOREFRONT' AND NOT (COALESCE(attribution, '{}'::jsonb) ? 'browserPurchaseAt')`;
  return taken === 1 ? purchaseEvent(orderId) : null;
}

export async function purchaseEvent(orderId: string): Promise<Extract<TrackEvent, { type: "order_placed" }>> {
  const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { product: { select: { brand: true, category: { select: { name: true } } } } } } } });
  return {
    type: "order_placed", orderNumber: o.orderNumber, eventId: `purchase:${o.id}`, valueInPaise: o.totalInPaise, taxInPaise: o.taxInPaise ?? 0, shippingInPaise: o.shippingInPaise + o.codFeeInPaise, coupon: o.discountCode,
    items: o.items.map((i) => ({ id: i.variantId ?? i.productId ?? i.id, name: i.productNameSnapshot, variant: i.variantLabelSnapshot, brand: i.product?.brand, category: i.product?.category?.name, priceInPaise: i.priceInPaiseSnapshot, quantity: i.quantity })),
  };
}
