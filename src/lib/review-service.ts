import { cache } from "react";
import { prisma } from "@/lib/db";
import { merchantAddressTx, queueStoreEmailTx } from "@/lib/notifications/queue";
import { readReviewSettings } from "@/lib/store-settings";

/** Reviews (ADR-033): one for each delivered purchase, by its buyer, public when the merchant says so. */
export class ReviewError extends Error {}

/** False hides stars, lists and entries everywhere (SF-REV-07). One read per request. */
export const reviewsAreOn = cache(async (storeId: string): Promise<boolean> => readReviewSettings((await prisma.store.findUnique({ where: { id: storeId }, select: { settings: true } }))?.settings).enabled);

export type ReviewableItem = { orderItemId: string; productId: string; slug: string; name: string; imageUrl: string | null };

/** Delivered purchases of this customer without a review. */
export async function reviewableItems(storeId: string, customerId: string, only: { productSlug?: string; orderItemId?: string } = {}): Promise<ReviewableItem[]> {
  const items = await prisma.orderItem.findMany({
    where: {
      ...(only.orderItemId ? { id: only.orderItemId } : {}), order: { storeId, customerId }, review: null, product: { storeId, deletedAt: null, ...(only.productSlug ? { slug: only.productSlug } : {}) },
      shipmentItems: { some: { shipment: { status: "DELIVERED", direction: "FORWARD" } } },
    },
    orderBy: { order: { placedAt: "desc" } }, take: 50, select: { id: true, productNameSnapshot: true, variantLabelSnapshot: true, imageUrlSnapshot: true, product: { select: { id: true, slug: true } } },
  });
  return items.flatMap((i) => (i.product ? [{ orderItemId: i.id, productId: i.product.id, slug: i.product.slug, name: i.variantLabelSnapshot ? `${i.productNameSnapshot} (${i.variantLabelSnapshot})` : i.productNameSnapshot, imageUrl: i.imageUrlSnapshot }] : []));
}

export type NewReview = { orderItemId: string; rating: number; title: string | null; comment: string; authorName: string; authorLocation: string | null; photoIds: string[] };

/** Everything that proves the purchase comes from the server; the browser only sends the opinion (AC-REV-01, 02). */
export async function createReview(store: { id: string; settings: unknown }, customerId: string, input: NewReview): Promise<"PENDING" | "APPROVED"> {
  const settings = readReviewSettings(store.settings);
  if (!settings.enabled) throw new ReviewError("This store does not take reviews at the moment.");
  const item = (await reviewableItems(store.id, customerId, { orderItemId: input.orderItemId }))[0];
  if (!item) throw new ReviewError("You can review an item once, after it was delivered to you.");
  const photoIds = settings.allowPhotos ? [...new Set(input.photoIds)] : [];
  const status = settings.requireApproval ? "PENDING" : "APPROVED";
  await prisma.$transaction(async (tx) => {
    // Uploaded by a shopper of this store and not used in another review.
    if (photoIds.length > 0 && (await tx.mediaAsset.count({ where: { id: { in: photoIds }, storeId: store.id, folder: "reviews", uploadedByUserId: null, reviewMedia: { none: {} } } })) !== photoIds.length) throw new ReviewError("A photo could not be found. Please add it again.");
    const { id } = await tx.review.create({
      data: {
        storeId: store.id, productId: item.productId, customerId, orderItemId: item.orderItemId, rating: input.rating, title: input.title, comment: input.comment, authorName: input.authorName, authorLocation: input.authorLocation,
        status, isApproved: status === "APPROVED", isVerifiedBuyer: true, media: { create: photoIds.map((mediaId, position) => ({ mediaId, position })) },
      },
    });
    const to = await merchantAddressTx(tx, store.id);
    if (to) await queueStoreEmailTx(tx, { storeId: store.id, type: "MERCHANT_REVIEW", key: id, to, payload: { reason: `${item.name}: ${input.rating} of 5 stars by ${input.authorName}\n\n${input.comment}` } });
  });
  return status;
}
