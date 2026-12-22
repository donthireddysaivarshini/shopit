"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getWishlist, saveWishlist } from "@/lib/wishlist";

export async function toggleWishlistAction(storeId: string, subdomainParam: string, productId: string): Promise<void> {
  const product = await prisma.product.findFirst({
    where: { id: productId, storeId, isActive: true },
    select: { id: true },
  });
  if (!product) return;

  const current = await getWishlist(storeId);
  const next = current.includes(productId)
    ? current.filter((id) => id !== productId)
    : [...current, productId];

  await saveWishlist(storeId, next);
  revalidatePath(`/storefront/${subdomainParam}`);
  revalidatePath(`/storefront/${subdomainParam}/wishlist`);
}
