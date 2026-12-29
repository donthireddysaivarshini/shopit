import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { resolveSellableLine } from "@/lib/catalog/sellable";

export type CartItem = { productId: string; variantId?: string; quantity: number };

/** Two lines are the same cart line iff productId AND variantId (or its absence) match. */
export function cartLineKey(productId: string, variantId?: string | null): string {
  return `${productId}:${variantId ?? "base"}`;
}

function cartCookieName(storeId: string): string {
  return `shopit_cart_${storeId}`;
}

export async function getGuestCart(storeId: string): Promise<CartItem[]> {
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
        Number.isInteger(item.quantity) &&
        item.quantity > 0
    );
  } catch {
    return [];
  }
}

export async function saveGuestCart(storeId: string, items: CartItem[]): Promise<void> {
  const store = await cookies();
  store.set(cartCookieName(storeId), JSON.stringify(items), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearGuestCart(storeId: string): Promise<void> {
  const store = await cookies();
  store.delete(cartCookieName(storeId));
}

export async function getCustomerCartItems(storeId: string, customerId: string): Promise<CartItem[]> {
  const cart = await prisma.cart.findUnique({
    where: { storeId_customerId: { storeId, customerId } },
    include: { items: { orderBy: { createdAt: "asc" } } },
  });
  if (!cart) return [];
  return cart.items.map((item) => ({
    productId: item.productId,
    variantId: item.variantId ?? undefined,
    quantity: item.quantity,
  }));
}

async function getOrCreateCustomerCart(storeId: string, customerId: string) {
  return prisma.cart.upsert({
    where: { storeId_customerId: { storeId, customerId } },
    create: { storeId, customerId },
    update: {},
  });
}

export async function upsertCustomerCartItem(
  storeId: string,
  customerId: string,
  productId: string,
  variantId: string | undefined,
  deltaQuantity: number
): Promise<void> {
  const cart = await getOrCreateCustomerCart(storeId, customerId);
  const lineKey = cartLineKey(productId, variantId);
  const existing = await prisma.cartItem.findUnique({
    where: { cartId_lineKey: { cartId: cart.id, lineKey } },
  });

  if (existing) {
    const nextQty = Math.min(99, existing.quantity + deltaQuantity);
    if (nextQty <= 0) {
      await prisma.cartItem.delete({ where: { id: existing.id } });
    } else {
      await prisma.cartItem.update({
        where: { id: existing.id },
        data: { quantity: nextQty },
      });
    }
    return;
  }

  if (deltaQuantity <= 0) return;
  await prisma.cartItem.create({
    data: {
      cartId: cart.id,
      lineKey,
      productId,
      variantId: variantId ?? null,
      quantity: Math.min(99, deltaQuantity),
    },
  });
}

export async function setCustomerCartItemQuantity(
  storeId: string,
  customerId: string,
  productId: string,
  variantId: string | undefined,
  quantity: number
): Promise<void> {
  const cart = await getOrCreateCustomerCart(storeId, customerId);
  const lineKey = cartLineKey(productId, variantId);
  if (quantity <= 0) {
    await prisma.cartItem.deleteMany({ where: { cartId: cart.id, lineKey } });
    return;
  }
  const capped = Math.min(99, quantity);
  await prisma.cartItem.upsert({
    where: { cartId_lineKey: { cartId: cart.id, lineKey } },
    create: { cartId: cart.id, lineKey, productId, variantId: variantId ?? null, quantity: capped },
    update: { quantity: capped },
  });
}

export async function clearCustomerCart(storeId: string, customerId: string): Promise<void> {
  const cart = await prisma.cart.findUnique({
    where: { storeId_customerId: { storeId, customerId } },
    select: { id: true },
  });
  if (!cart) return;
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
}

/** Reads the active cart: DB for authenticated shopper, HTTP-only cookie for guest. */
export async function getCart(storeId: string): Promise<CartItem[]> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (shopper) {
    return getCustomerCartItems(storeId, shopper.id);
  }
  return getGuestCart(storeId);
}

/** Replaces the active cart (DB if shopper is signed in, guest cookie otherwise). */
export async function saveCart(storeId: string, items: CartItem[]): Promise<void> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (!shopper) {
    await saveGuestCart(storeId, items);
    return;
  }

  const cart = await getOrCreateCustomerCart(storeId, shopper.id);
  await prisma.$transaction(async (tx) => {
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    if (items.length > 0) {
      await tx.cartItem.createMany({
        data: items.map((item) => ({
          cartId: cart.id,
          lineKey: cartLineKey(item.productId, item.variantId),
          productId: item.productId,
          variantId: item.variantId ?? null,
          quantity: Math.min(99, Math.max(1, item.quantity)),
        })),
      });
    }
  });
}

/** Clears both DB cart (if authenticated) and guest cookie. */
export async function clearCart(storeId: string): Promise<void> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (shopper) {
    await clearCustomerCart(storeId, shopper.id);
  }
  await clearGuestCart(storeId);
}

/**
 * Pure helper to merge guest cart lines into existing DB cart lines (sums quantities, caps at 99).
 */
export function mergeCartLines(existing: CartItem[], guest: CartItem[]): CartItem[] {
  const map = new Map<string, CartItem>();
  for (const item of existing) {
    const key = cartLineKey(item.productId, item.variantId);
    map.set(key, { ...item, quantity: Math.min(99, item.quantity) });
  }
  for (const item of guest) {
    const key = cartLineKey(item.productId, item.variantId);
    const prev = map.get(key);
    if (prev) {
      map.set(key, { ...prev, quantity: Math.min(99, prev.quantity + item.quantity) });
    } else {
      map.set(key, { ...item, quantity: Math.min(99, item.quantity) });
    }
  }
  return Array.from(map.values());
}

/**
 * Merges guest cart items (validating they belong to `storeId` and are active) into the
 * customer's DB cart and clears the guest cart cookie.
 */
export async function mergeGuestCartIntoCustomer(
  storeId: string,
  customerId: string,
  guestItemsInput?: CartItem[]
): Promise<number> {
  const guestItems = guestItemsInput ?? (await getGuestCart(storeId));
  if (guestItems.length === 0) return 0;

  const productIds = Array.from(new Set(guestItems.map((i) => i.productId)));
  const validProducts = await prisma.product.findMany({
    where: { id: { in: productIds }, storeId },
    include: { variants: true },
  });

  const validGuestItems = guestItems.filter(
    (item) => resolveSellableLine(validProducts.find((p) => p.id === item.productId), item.variantId).ok
  );

  if (validGuestItems.length > 0) {
    const cart = await getOrCreateCustomerCart(storeId, customerId);
    const existingRows = await prisma.cartItem.findMany({ where: { cartId: cart.id } });
    const existing: CartItem[] = existingRows.map((r) => ({
      productId: r.productId,
      variantId: r.variantId ?? undefined,
      quantity: r.quantity,
    }));
    const inStock = (item: CartItem) => {
      const product = validProducts.find((p) => p.id === item.productId);
      if (!product || !product.trackInventory || product.continueSellingOutOfStock) return item.quantity;
      const stock = item.variantId ? (product.variants.find((v) => v.id === item.variantId)?.inventory ?? 0) : product.inventory;
      return Math.min(item.quantity, Math.max(1, stock));
    };
    // Both bags together must not promise more than there is (AU-CUS-09).
    const merged = mergeCartLines(existing, validGuestItems).map((item) => ({ ...item, quantity: inStock(item) }));

    await prisma.$transaction(async (tx) => {
      for (const item of merged) {
        const lineKey = cartLineKey(item.productId, item.variantId);
        await tx.cartItem.upsert({
          where: { cartId_lineKey: { cartId: cart.id, lineKey } },
          create: {
            cartId: cart.id,
            lineKey,
            productId: item.productId,
            variantId: item.variantId ?? null,
            quantity: item.quantity,
          },
          update: { quantity: item.quantity },
        });
      }
    });
  }

  await clearGuestCart(storeId);
  return validGuestItems.length;
}
