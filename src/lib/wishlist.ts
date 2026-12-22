import { cookies } from "next/headers";

function wishlistCookieName(storeId: string): string {
  return `shopit_wishlist_${storeId}`;
}

export async function getWishlist(storeId: string): Promise<string[]> {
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

export async function saveWishlist(storeId: string, productIds: string[]): Promise<void> {
  const store = await cookies();
  store.set(wishlistCookieName(storeId), JSON.stringify(productIds), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}
