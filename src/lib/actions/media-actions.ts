"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { findMediaUsage, type MediaUse } from "@/lib/media";
import { deleteStoredImage } from "@/lib/storage";

export type MediaActionResult = { ok: true } | { ok: false; error: string; usedIn?: MediaUse[] };

/** Photos belong to the catalogue and to the store design, so either permission is enough. */
async function requireMediaPermission(storeId: string) {
  try {
    return await requireStorePermission(storeId, "CATALOG_WRITE");
  } catch (err) {
    if (err instanceof ForbiddenError) return requireStorePermission(storeId, "THEME_WRITE");
    throw err;
  }
}

export async function updateMediaAssetAction(storeId: string, mediaId: string, alt: string): Promise<MediaActionResult> {
  try {
    await requireMediaPermission(storeId);
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }
  const parsed = z.string().trim().max(200).safeParse(alt);
  if (!parsed.success) return { ok: false, error: "The description can have at most 200 characters." };

  const { count } = await prisma.mediaAsset.updateMany({ where: { id: mediaId, storeId }, data: { alt: parsed.data } });
  if (count === 0) return { ok: false, error: "This photo no longer exists." };
  // Products that did not write their own description follow the library.
  await prisma.$executeRaw`UPDATE "Product" p
    SET "imageAlts" = p."imageAlts" || jsonb_build_object(m.url, m.alt)
    FROM "ProductMedia" pm JOIN "MediaAsset" m ON m.id = pm."mediaId"
    WHERE pm."productId" = p.id AND pm."altOverride" IS NULL AND m.id = ${mediaId} AND m."storeId" = ${storeId} AND p."storeId" = ${storeId}`;
  revalidatePath(`/dashboard/stores/${storeId}/media`);
  return { ok: true };
}

export async function deleteMediaAssetAction(storeId: string, mediaId: string): Promise<MediaActionResult> {
  let userId: string;
  try {
    userId = (await requireMediaPermission(storeId)).user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }
  const asset = await prisma.mediaAsset.findFirst({ where: { id: mediaId, storeId } });
  if (!asset) return { ok: false, error: "This photo no longer exists." };

  const usedIn = await findMediaUsage(storeId, asset);
  if (usedIn.length > 0) return { ok: false, error: "This photo is in use. Remove it from these places first.", usedIn };

  // Deleted products keep no claim on a photo. A product that took it a moment ago does, and the
  // database then refuses the delete.
  try {
    await prisma.$transaction([
      prisma.productMedia.deleteMany({ where: { mediaId, storeId, product: { deletedAt: { not: null } } } }),
      prisma.mediaAsset.delete({ where: { id: mediaId, storeId } }),
    ]);
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "P2003") {
      return { ok: false, error: "This photo was just added to a product. Reload the page to see where." };
    }
    throw err;
  }
  if (asset.storageKey) {
    await deleteStoredImage(asset.storageKey).catch((err) => console.error("[media] files left behind:", asset.storageKey, err instanceof Error ? err.message : err));
  }
  await logActivity({ storeId, actorUserId: userId, action: "MEDIA_DELETED", entityType: "MediaAsset", entityId: mediaId });
  revalidatePath(`/dashboard/stores/${storeId}/media`);
  return { ok: true };
}
