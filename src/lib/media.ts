import { createHash, randomUUID } from "node:crypto";
import type { MediaAsset, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { fetchPublicFile } from "@/lib/public-fetch";
import { deleteStoredImage, deriveImageSizes, MAX_IMAGE_BYTES, removeVideoPlace, storeFiles, validateImageBuffer, VIDEO_FILES, type VideoMime } from "@/lib/storage";

/** Media library (ADR-014): every picture a store uses has a record, so it can be reused and safely deleted. */
type Tx = Prisma.TransactionClient;

export const MEDIA_FOLDERS = ["products", "theme", "general"] as const;
export const isMediaFolder = (value: string): value is (typeof MEDIA_FOLDERS)[number] =>
  (MEDIA_FOLDERS as readonly string[]).includes(value);

export async function createImageAsset(input: {
  storeId: string;
  userId: string | null;
  buffer: Buffer;
  folder: string;
  alt: string;
  id?: string;
}): Promise<MediaAsset> {
  const image = await deriveImageSizes(input.buffer);
  const id = input.id ?? randomUUID();
  const storageKey = `stores/${input.storeId}/media/${id}`;
  const base = await storeFiles(storageKey, image.files);
  try {
    return await prisma.mediaAsset.create({
      data: {
        id,
        storeId: input.storeId,
        storageKey,
        url: `${base}/${image.files[image.files.length - 1].name}`,
        bytes: image.files.reduce((sum, file) => sum + file.body.length, 0),
        width: image.width,
        height: image.height,
        blurDataUrl: image.blurDataUrl,
        alt: input.alt,
        folder: input.folder,
        uploadedByUserId: input.userId,
      },
    });
  } catch (err) {
    await deleteStoredImage(storageKey).catch(() => undefined);
    throw err;
  }
}

export async function createVideoAsset(input: { storeId: string; userId: string | null; buffer: Buffer; mime: VideoMime; folder: string; alt: string }): Promise<MediaAsset> {
  const { storeId, buffer, mime } = input;
  const id = randomUUID();
  const storageKey = `stores/${storeId}/media/${id}`;
  const base = await storeFiles(storageKey, [{ name: VIDEO_FILES[mime], body: removeVideoPlace(buffer) }], mime);
  try {
    return await prisma.mediaAsset.create({
      data: { id, storeId, kind: "VIDEO", storageKey, url: `${base}/${VIDEO_FILES[mime]}`, mimeType: mime, bytes: buffer.length, alt: input.alt, folder: input.folder, uploadedByUserId: input.userId },
    });
  } catch (err) {
    await deleteStoredImage(storageKey).catch(() => undefined);
    throw err;
  }
}

/**
 * Copies a photo from another website into the library. The id is made from the address, so importing
 * the same spreadsheet again reuses the photo instead of copying it once more.
 */
export async function importImageFromUrl(storeId: string, url: string, userId: string | null): Promise<string> {
  const id = `imp_${createHash("sha256").update(`${storeId}|${url}`).digest("hex").slice(0, 32)}`;
  const known = await prisma.mediaAsset.findFirst({ where: { storeId, OR: [{ id }, { url }] }, select: { id: true } });
  if (known) return known.id;
  const buffer = await fetchPublicFile(url, MAX_IMAGE_BYTES);
  const check = validateImageBuffer(buffer);
  if (!check.ok) throw new Error(check.error);
  return (await createImageAsset({ id, storeId, userId, buffer, folder: "products", alt: "" })).id;
}

export type ProductPhoto = { mediaId: string; alt?: string; optionValueId?: string | null };

/**
 * Replaces the photos of a product. The old "images" columns are kept equal to it, because the
 * templates still read them. Media of another store is refused.
 */
export async function setProductPhotosTx(tx: Tx, storeId: string, productId: string, photos: ProductPhoto[]): Promise<void> {
  const assets = new Map(
    (await tx.mediaAsset.findMany({ where: { storeId, kind: "IMAGE", id: { in: photos.map((p) => p.mediaId) } } })).map((a) => [a.id, a])
  );
  const known = photos.filter((p, i) => assets.has(p.mediaId) && photos.findIndex((q) => q.mediaId === p.mediaId) === i);
  const altOf = (p: ProductPhoto) => p.alt?.trim() || assets.get(p.mediaId)!.alt;

  await tx.productMedia.deleteMany({ where: { productId } });
  await tx.productMedia.createMany({
    data: known.map((p, position) => ({
      storeId,
      productId,
      mediaId: p.mediaId,
      position,
      altOverride: altOf(p) === assets.get(p.mediaId)!.alt ? null : altOf(p),
      optionValueId: p.optionValueId ?? null,
    })),
  });
  await tx.$executeRaw`UPDATE "Product" SET images = ${known.map((p) => assets.get(p.mediaId)!.url)},
    "imageAlts" = ${JSON.stringify(Object.fromEntries(known.map((p) => [assets.get(p.mediaId)!.url, altOf(p)])))}::jsonb
    WHERE id = ${productId} AND "storeId" = ${storeId}`;
}

/** For sample products and spreadsheet imports, whose photos are addresses and not uploads. */
export async function setProductPhotosFromUrlsTx(tx: Tx, storeId: string, productId: string, urls: string[]): Promise<void> {
  const photos: ProductPhoto[] = [];
  for (const url of new Set(urls)) {
    const asset =
      (await tx.mediaAsset.findFirst({ where: { storeId, url }, select: { id: true } })) ??
      (await tx.mediaAsset.create({ data: { storeId, url, folder: "products" }, select: { id: true } }));
    photos.push({ mediaId: asset.id });
  }
  await setProductPhotosTx(tx, storeId, productId, photos);
}

export type MediaUse = { label: string; href: string };

/** Every place that shows the picture, in words the merchant understands. */
export async function findMediaUsage(storeId: string, asset: Pick<MediaAsset, "id" | "url" | "storageKey">): Promise<MediaUse[]> {
  const base = `/dashboard/stores/${storeId}`;
  const [products, categories, collections, charts, store, sections, [themes, versions], pages, returns, reviews] = await Promise.all([
    prisma.product.findMany({
      where: { storeId, deletedAt: null, OR: [{ media: { some: { mediaId: asset.id } } }, { videoMediaId: asset.id }] },
      select: { id: true, name: true },
    }),
    prisma.category.findMany({ where: { storeId, imageMediaId: asset.id }, select: { name: true } }),
    prisma.collection.findMany({ where: { storeId, imageMediaId: asset.id }, select: { name: true } }),
    prisma.sizeChart.findMany({ where: { storeId, imageMediaId: asset.id }, select: { name: true } }),
    prisma.store.findUnique({ where: { id: storeId }, select: { theme: true, draftTheme: true, customFields: true } }),
    prisma.themeSection.findMany({ where: { storeId }, select: { config: true } }),
    Promise.all([
      prisma.storeTheme.findMany({ where: { storeId }, select: { document: true } }),
      prisma.themeVersion.findMany({ where: { storeId }, select: { document: true } }),
    ]),
    prisma.page.findMany({ where: { storeId }, select: { title: true, contentMd: true } }),
    prisma.returnRequest.findMany({ where: { storeId, photos: { array_contains: [asset.id] } }, select: { order: { select: { orderNumber: true } } } }),
    prisma.review.findMany({ where: { storeId, media: { some: { mediaId: asset.id } } }, select: { authorName: true } }),
  ]);
  const mentions = (value: unknown) => {
    const text = JSON.stringify(value ?? null);
    return text.includes(asset.id) || text.includes(asset.storageKey || asset.url);
  };
  return [
    ...products.map((p) => ({ label: `Product "${p.name}"`, href: `${base}/products/${p.id}` })),
    ...categories.map((c) => ({ label: `Category "${c.name}"`, href: `${base}/categories` })),
    ...collections.map((c) => ({ label: `Collection "${c.name}"`, href: `${base}/collections` })),
    ...charts.map((c) => ({ label: `Size chart "${c.name}"`, href: `${base}/collections` })),
    ...(mentions([store, sections, themes]) ? [{ label: "Store design", href: `${base}/customize` }] : []),
    ...(versions.some(mentions) ? [{ label: "A saved version of the store design", href: `${base}/customize` }] : []),
    ...pages.filter(mentions).map((p) => ({ label: `Page "${p.title}"`, href: `${base}/pages` })),
    ...returns.map((r) => ({ label: `Return of order ${r.order.orderNumber}`, href: `${base}/returns` })),
    ...reviews.map((r) => ({ label: `Review by ${r.authorName}`, href: `${base}/reviews` })),
  ];
}
