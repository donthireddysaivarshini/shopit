import { cookies } from "next/headers";

export type CartItem = { productId: string; variantId?: string; quantity: number };

/** Two lines are the same cart line iff productId AND variantId (or its absence) match. */
export function cartLineKey(productId: string, variantId?: string | null): string {
  return `${productId}:${variantId ?? "base"}`;
}

function cartCookieName(storeId: string): string {
  return `shopit_cart_${storeId}`;
}

export async function getCart(storeId: string): Promise<CartItem[]> {
  const store = await cookies();
  const raw = store.get(cartCookieName(storeId))?.value;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CartItem =>
        typeof item?.productId === "string" &&
        (item.variantId === undefined || typeof item.variantId === "string") &&
        typeof item?.quantity === "number" &&
        item.quantity > 0
    );
  } catch {
    return [];
  }
}

export async function saveCart(storeId: string, items: CartItem[]): Promise<void> {
  const store = await cookies();
  store.set(cartCookieName(storeId), JSON.stringify(items), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearCart(storeId: string): Promise<void> {
  const store = await cookies();
  store.delete(cartCookieName(storeId));
}
