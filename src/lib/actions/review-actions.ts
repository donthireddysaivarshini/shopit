"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";
import { createReview, ReviewError } from "@/lib/review-service";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";

export type ReviewResult = { error: string | null; message?: string };

const reviewSchema = z.object({
  orderItemId: z.string().min(1).max(60),
  rating: z.number("Choose 1 to 5 stars.").int().min(1, "Choose 1 to 5 stars.").max(5),
  title: z.string().trim().max(80, "The title can have at most 80 letters.").default(""),
  comment: z.string().trim().min(10, "Write at least 10 letters.").max(2000, "Write at most 2000 letters."),
  authorName: z.string().trim().min(1, "Enter the name to show.").max(80),
  authorLocation: z.string().trim().max(80).default(""),
  photoMediaIds: z.array(z.string().min(1).max(60)).max(4, "Add at most 4 photos.").default([]),
});

export async function submitReviewAction(param: string, input: z.input<typeof reviewSchema>): Promise<ReviewResult> {
  const target = await getActionStore(param);
  if (!target || target.isPreview) return { error: STORE_UNAVAILABLE };
  const shopper = await getAuthenticatedShopper(target.storeId);
  if (!shopper) return { error: "Please sign in to write a review." };
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!(await allowAttempt("review", null, { key: shopper.id, limit: 20, windowSeconds: 3600 }))) return { error: TOO_MANY };
  const { photoMediaIds, title, authorLocation, ...rest } = parsed.data;
  try {
    const status = await createReview(target.store, shopper.id, { ...rest, title: title || null, authorLocation: authorLocation || null, photoIds: photoMediaIds });
    revalidatePath(target.path, "layout");
    return { error: null, message: status === "APPROVED" ? "Thanks for your review. It's now live." : "Thanks for your review. It will appear once the store has approved it." };
  } catch (err) {
    if (err instanceof ReviewError) return { error: err.message };
    if ((err as { code?: string }).code === "P2002") return { error: "You have reviewed this item already." };
    throw err;
  }
}

async function moderate(storeId: string, reviewId: string, action: string, change: Parameters<typeof prisma.review.updateMany>[0]["data"]): Promise<ReviewResult> {
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const { count } = await prisma.review.updateMany({ where: { id: reviewId, storeId }, data: change });
    if (count === 0) return { error: "Review not found." };
    await logActivity({ storeId, actorUserId: user.id, action, entityType: "Review", entityId: reviewId });
    revalidatePath(`/dashboard/stores/${storeId}/reviews`);
    revalidatePath("/storefront", "layout");
    return { error: null };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

export async function moderateReviewAction(storeId: string, reviewId: string, status: string): Promise<ReviewResult> {
  const parsed = z.enum(["APPROVED", "REJECTED", "PENDING"]).safeParse(status);
  if (!parsed.success) return { error: "Unknown state." };
  return moderate(storeId, reviewId, `REVIEW_${parsed.data}`, { status: parsed.data, isApproved: parsed.data === "APPROVED", ...(parsed.data === "APPROVED" ? {} : { isFeatured: false }) });
}

export async function replyToReviewAction(storeId: string, reviewId: string, reply: string): Promise<ReviewResult> {
  const parsed = z.string().trim().max(1000, "The answer can have at most 1000 letters.").safeParse(reply);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  return moderate(storeId, reviewId, "REVIEW_ANSWERED", { merchantReply: parsed.data || null, merchantRepliedAt: parsed.data ? new Date() : null });
}

export async function setReviewFeaturedAction(storeId: string, reviewId: string, isFeatured: boolean): Promise<ReviewResult> {
  return moderate(storeId, reviewId, isFeatured === true ? "REVIEW_FEATURED" : "REVIEW_NOT_FEATURED", { isFeatured: isFeatured === true });
}

/** For a photo that shows something it should not; the words of the buyer are never changed. */
export async function removeReviewPhotoAction(storeId: string, reviewId: string, mediaId: string): Promise<ReviewResult> {
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const { count } = await prisma.reviewMedia.deleteMany({ where: { mediaId, reviewId, review: { storeId } } });
    if (count === 0) return { error: "Photo not found." };
    await logActivity({ storeId, actorUserId: user.id, action: "REVIEW_PHOTO_REMOVED", entityType: "Review", entityId: reviewId });
    revalidatePath(`/dashboard/stores/${storeId}/reviews`);
    return { error: null };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

export async function updateReviewSettingsAction(storeId: string, input: { enabled: boolean; requireApproval: boolean; allowPhotos: boolean }): Promise<ReviewResult> {
  try {
    const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
    const reviews = z.object({ enabled: z.boolean(), requireApproval: z.boolean(), allowPhotos: z.boolean() }).parse(input);
    await prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ settings: unknown }[]>`SELECT settings FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      await tx.store.update({ where: { id: storeId }, data: { settings: { ...(row.settings as object), reviews } } });
    });
    await logActivity({ storeId, actorUserId: user.id, action: "REVIEW_SETTINGS_UPDATED", entityType: "Store", entityId: storeId });
    revalidatePath(`/dashboard/stores/${storeId}/reviews`);
    revalidatePath("/storefront", "layout");
    return { error: null, message: "Saved." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}
