"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getGuestWishlist, saveGuestWishlist } from "@/lib/wishlist";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getActionStore } from "@/lib/request-store";

export async function toggleWishlistAction(subdomainParam: string, productId: string): Promise<void> {
  const target = await getActionStore(subdomainParam);
  if (!target) return;
  const { storeId, path } = target;

  const product = await prisma.product.findFirst({
    where: { id: productId, storeId, isActive: true, deletedAt: null },
    select: { id: true },
  });
  if (!product) return;

  const shopper = await getAuthenticatedShopper(storeId);
  if (shopper) {
    const existing = await prisma.wishlistItem.findUnique({
      where: { storeId_customerId_productId: { storeId, customerId: shopper.id, productId } },
    });
    if (existing) {
      await prisma.wishlistItem.delete({ where: { id: existing.id } });
    } else {
      await prisma.wishlistItem.create({
        data: { storeId, customerId: shopper.id, productId },
      });
    }
  } else {
    const current = await getGuestWishlist(storeId);
    const next = current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId];
    await saveGuestWishlist(storeId, next);
  }

  revalidatePath(path);
  revalidatePath(`${path}/wishlist`);
  revalidatePath(`${path}/account`);
}
