"use server";

import { randomBytes } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getCart } from "@/lib/cart";
import { requireStorePermission } from "@/lib/dal";
import { revalidatePath } from "next/cache";

const emailSchema = z.string().trim().email("Enter a valid email address.").max(254);

export async function subscribeNewsletterAction(
  storeId: string,
  rawEmail: string
): Promise<{ ok: boolean; error?: string }> {
  const parsed = emailSchema.safeParse(rawEmail.toLowerCase());
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid email." };
  }

  await prisma.newsletterSubscriber.upsert({
    where: { storeId_email: { storeId, email: parsed.data } },
    create: { storeId, email: parsed.data },
    update: { unsubscribedAt: null },
  });
  return { ok: true };
}

export async function captureAbandonedCartAction(
  storeId: string,
  contact: { email?: string; phone?: string },
  subtotalInPaise: number
): Promise<{ ok: boolean; recoveryToken?: string }> {
  const items = await getCart(storeId);
  if (items.length === 0) return { ok: false };

  const token = randomBytes(16).toString("hex");
  await prisma.abandonedCart.create({
    data: {
      storeId,
      customerEmail: contact.email?.trim() || null,
      customerPhone: contact.phone?.trim() || null,
      items,
      subtotalInPaise: Math.max(0, Math.round(subtotalInPaise)),
      recoveryToken: token,
    },
  });
  return { ok: true, recoveryToken: token };
}

const GA4_REGEX = /^G-[A-Z0-9]{6,15}$/;
const META_PIXEL_REGEX = /^\d{10,20}$/;

export async function updateStoreTrackingPixelsAction(
  storeId: string,
  ga4MeasurementId: string,
  metaPixelId: string
): Promise<{ ok: boolean; error?: string }> {
  await requireStorePermission(storeId, "THEME_WRITE");
  const ga4 = ga4MeasurementId.trim().toUpperCase();
  const meta = metaPixelId.trim();
  if (ga4 && !GA4_REGEX.test(ga4)) {
    return { ok: false, error: "GA4 Measurement ID must look like G-XXXXXXXXXX." };
  }
  if (meta && !META_PIXEL_REGEX.test(meta)) {
    return { ok: false, error: "Meta Pixel ID must be numeric (10-20 digits)." };
  }

  await prisma.storeProfile.upsert({
    where: { storeId },
    create: { storeId, ga4MeasurementId: ga4 || null, metaPixelId: meta || null },
    update: { ga4MeasurementId: ga4 || null, metaPixelId: meta || null },
  });
  revalidatePath(`/dashboard/stores/${storeId}/settings`);
  return { ok: true };
}
