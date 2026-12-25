import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";

function wishlistCookieName(storeId: string): string {
  return `shopit_wishlist_${storeId}`;
}

export async function getGuestWishlist(storeId: string): Promise<string[]> {
  const store = await cookies();
  const raw = store.get(wishlistCookieName(storeId))?.value;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export async function saveGuestWishlist(storeId: string, productIds: string[]): Promise<void> {
  const store = await cookies();
  store.set(wishlistCookieName(storeId), JSON.stringify(productIds), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearGuestWishlist(storeId: string): Promise<void> {
  const store = await cookies();
  store.delete(wishlistCookieName(storeId));
}

export async function getWishlist(storeId: string): Promise<string[]> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (shopper) {
    const rows = await prisma.wishlistItem.findMany({
      where: { storeId, customerId: shopper.id },
      select: { productId: true },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((r) => r.productId);
  }
  return getGuestWishlist(storeId);
}

export async function saveWishlist(storeId: string, productIds: string[]): Promise<void> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (!shopper) {
    await saveGuestWishlist(storeId, productIds);
    return;
  }

  const uniqueIds = Array.from(new Set(productIds));
  await prisma.$transaction(async (tx) => {
    await tx.wishlistItem.deleteMany({ where: { storeId, customerId: shopper.id } });
    if (uniqueIds.length > 0) {
      await tx.wishlistItem.createMany({
        data: uniqueIds.map((productId) => ({ storeId, customerId: shopper.id, productId })),
        skipDuplicates: true,
      });
    }
  });
}

/**
 * Merges guest wishlist product IDs into DB (strictly filtered to active products of `storeId`)
 * and clears the guest cookie.
 */
export async function mergeGuestWishlistIntoCustomer(
  storeId: string,
  customerId: string,
  guestIdsInput?: string[]
): Promise<number> {
  const guestIds = Array.from(new Set(guestIdsInput ?? (await getGuestWishlist(storeId))));
  if (guestIds.length === 0) return 0;

  const validProducts = await prisma.product.findMany({
    where: { id: { in: guestIds }, storeId, isActive: true, deletedAt: null },
    select: { id: true },
  });

  if (validProducts.length > 0) {
    await prisma.wishlistItem.createMany({
      data: validProducts.map((p) => ({ storeId, customerId, productId: p.id })),
      skipDuplicates: true,
    });
  }

  await clearGuestWishlist(storeId);
  return validProducts.length;
}
