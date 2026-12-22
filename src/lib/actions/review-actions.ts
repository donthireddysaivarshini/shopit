"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";

export type ReviewFormState = { error: string | null };

export async function submitReviewAction(
  productId: string,
  subdomainParam: string,
  productSlug: string,
  _prevState: ReviewFormState,
  formData: FormData
): Promise<ReviewFormState> {
  const authorName = String(formData.get("authorName") ?? "").trim().slice(0, 80);
  const rating = Number(formData.get("rating") ?? 0);
  const comment = String(formData.get("comment") ?? "").trim().slice(0, 2000);

  if (!authorName || !comment) {
    return { error: "Please fill in your name and a comment." };
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { error: "Please select a rating from 1 to 5." };
  }

  const store = await getStoreByParam(subdomainParam);
  if (!store || store.status !== "ACTIVE") {
    return { error: "This store is not accepting reviews." };
  }

  const product = await prisma.product.findFirst({
    where: { id: productId, storeId: store.id, isActive: true },
    select: { id: true },
  });
  if (!product) {
    return { error: "Product not found." };
  }

  await prisma.review.create({ data: { productId, authorName, rating, comment } });

  revalidatePath(`/storefront/${subdomainParam}`);
  revalidatePath(`/storefront/${subdomainParam}/products/${productSlug}`);
  return { error: null };
}
