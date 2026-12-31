"use server";

import { z } from "zod";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { findProductCards } from "@/lib/catalog/product-cards";
import { prisma } from "@/lib/db";
import { isDemoStore } from "@/lib/demo-stores";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";
import type { ProductCardData } from "@/templates/core/settings";

/** Newest first, at most 8. Ids of other stores and products that are gone are left out (SF-HOME-08). */
export async function getRecentlyViewedAction(param: string, ids: string[]): Promise<ProductCardData[]> {
  const parsed = z.array(z.string().max(40)).max(8).safeParse(ids);
  const target = await getActionStore(param);
  if (!target || !parsed.success || parsed.data.length === 0) return [];
  const cards = await findProductCards(target.storeId, param, { where: { id: { in: parsed.data } }, take: 8 });
  return cards.sort((a, b) => parsed.data.indexOf(a.id) - parsed.data.indexOf(b.id));
}

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address."));

/** "Tell me when I can buy it". The same answer for a known address, so nobody learns who asked before. */
export async function notifyMeAction(param: string, productId: string, rawEmail: string): Promise<{ error: string | null }> {
  const target = await getActionStore(param);
  if (target && isDemoStore(target.store.subdomain)) return { error: "This is a demo shop, so your address was not saved." };
  if (!target || target.isPreview) return { error: STORE_UNAVAILABLE };
  const email = emailSchema.safeParse(rawEmail);
  if (!email.success) return { error: email.error.issues[0].message };
  if (!(await allowAttempt("notify-me", { limit: 10, windowSeconds: 3600 }))) return { error: TOO_MANY };
  const product = await prisma.product.findFirst({ where: { id: String(productId), storeId: target.storeId, status: "ACTIVE", isActive: true, deletedAt: null }, select: { id: true } });
  if (!product) return { error: "This product is no longer available." };
  await prisma.productAlert.upsert({
    where: { productId_email: { productId: product.id, email: email.data } },
    create: { storeId: target.storeId, productId: product.id, email: email.data },
    update: { notifiedAt: null },
  });
  return { error: null };
}

/** The answer is the same for a new and a known address, so nobody can find out who signed up (SF-HOME-06). */
export async function subscribeNewsletterAction(param: string, rawEmail: string): Promise<{ error: string | null }> {
  const target = await getActionStore(param);
  if (target && isDemoStore(target.store.subdomain)) return { error: "This is a demo shop, so your address was not saved." };
  if (!target || target.isPreview) return { error: STORE_UNAVAILABLE };
  const email = emailSchema.safeParse(rawEmail);
  if (!email.success) return { error: email.error.issues[0].message };
  if (!(await allowAttempt("newsletter", { limit: 5, windowSeconds: 3600 }))) return { error: TOO_MANY };
  await prisma.newsletterSubscriber.upsert({
    where: { storeId_email: { storeId: target.storeId, email: email.data } },
    create: { storeId: target.storeId, email: email.data },
    update: { unsubscribedAt: null },
  });
  return { error: null };
}
