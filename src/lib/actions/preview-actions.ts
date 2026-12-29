"use server";

import { logActivity } from "@/lib/audit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { newPreviewSecret, signPreviewKey } from "@/lib/preview-key";
import { getStorefrontUrl } from "@/lib/storefront-url";

export type PreviewLinkResult = { ok: true; url: string; expiresAt: string } | { ok: false; error: string };

/** A link anybody can open for 24 hours to see the draft. It gives no access to the dashboard. */
export async function createPreviewLinkAction(storeId: string): Promise<PreviewLinkResult> {
  try {
    const { user, store } = await requireStorePermission(storeId, "THEME_WRITE");
    let secret = store.previewSecret;
    if (!secret) {
      await prisma.store.updateMany({ where: { id: storeId, previewSecret: null }, data: { previewSecret: newPreviewSecret() } });
      secret = (await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { previewSecret: true } })).previewSecret!;
    }
    const { key, expiresAt } = signPreviewKey(storeId, secret);
    await logActivity({ storeId, actorUserId: user.id, action: "PREVIEW_LINK_CREATED", entityType: "Store", entityId: storeId });
    return { ok: true, url: `${getStorefrontUrl(store.subdomain)}/?preview=${key}`, expiresAt: expiresAt.toISOString() };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }
}

/** Ends every link that was shared so far. */
export async function revokePreviewLinksAction(storeId: string): Promise<{ error: string | null }> {
  try {
    const { user } = await requireStorePermission(storeId, "THEME_WRITE");
    await prisma.store.update({ where: { id: storeId }, data: { previewSecret: newPreviewSecret() } });
    await logActivity({ storeId, actorUserId: user.id, action: "PREVIEW_LINKS_REVOKED", entityType: "Store", entityId: storeId });
    return { error: null };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}
