import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { readCheckoutSettings } from "@/lib/store-settings";
import { cleanNote, MAX_CHOICES } from "@/lib/catalog/choices";
import { resolveSellableLine } from "@/lib/catalog/sellable";

/** The last price the shopper saw is kept only to say that it changed; it is never charged (SF-CART-15). */
export type CartItem = { productId: string; variantId?: string; quantity: number; seenPriceInPaise?: number; /** Chosen extras, sorted. */ optionIds?: string[]; note?: string };
export const MAX_CART_LINES = 50;

type Extras = Pick<CartItem, "optionIds" | "note">;
/** Two lines are the same cart line iff product, variant (or its absence), choices and note match. */
export function cartLineKey(productId: string, variantId?: string | null, extras?: Extras): string {
  const key = `${productId}:${variantId ?? "base"}`;
  if (!extras?.optionIds?.length && !extras?.note) return key;
  return `${key}:${createHash("sha256").update(JSON.stringify([[...(extras.optionIds ?? [])].sort(), extras.note ?? ""])).digest("hex").slice(0, 16)}`;
}
export const itemKey = (item: CartItem): string => cartLineKey(item.productId, item.variantId, item);
const withExtras = ({ optionIds, note }: Extras): Extras => ({ ...(optionIds?.length ? { optionIds: [...optionIds].sort() } : {}), ...(note ? { note } : {}) });

function cartCookieName(storeId: string): string {
  return `shopit_cart_${storeId}`;
}

/** 50 lines must fit into one cookie of 4 KB, so it is written as "product.variant.quantity.price~...". Choices and a note follow where there are any. */
const ID = /^[A-Za-z0-9_-]{1,40}$/;
export const writeCartCookie = (items: CartItem[]): string =>
  items
    .slice(0, MAX_CART_LINES)
    .map((i) => [i.productId, i.variantId ?? "", i.quantity, i.seenPriceInPaise ?? "", ...(i.optionIds?.length || i.note ? [(i.optionIds ?? []).join("-"), Buffer.from(i.note ?? "", "utf8").toString("base64url")] : [])].join("."))
    .join("~");
/** Browsers drop a cookie above 4 KB without a word. */
const MAX_COOKIE = 3800;

export function readCartCookie(raw: string): CartItem[] {
  let found: unknown[];
  if (raw.startsWith("[")) {
    try {
      found = JSON.parse(raw) as unknown[]; // bags from before Phase 8
    } catch {
      return [];
    }
  } else {
    found = raw.split("~").map((part) => {
      const [productId, variantId, quantity, price, options, note] = part.split(".");
      return {
        productId, variantId: variantId || undefined, quantity: Number(quantity), seenPriceInPaise: price ? Number(price) : undefined,
        ...withExtras({ optionIds: options?.split("-").filter((id) => ID.test(id)).slice(0, MAX_CHOICES), note: cleanNote(note ? Buffer.from(note, "base64url").toString("utf8") : "") }),
      };
    });
  }
  return (found as Partial<CartItem>[]).filter((i): i is CartItem =>
    Boolean(i) && typeof i.productId === "string" && ID.test(i.productId) && (i.variantId === undefined || (typeof i.variantId === "string" && ID.test(i.variantId))) &&
    Number.isInteger(i.quantity) && i.quantity! > 0 && (i.seenPriceInPaise === undefined || Number.isInteger(i.seenPriceInPaise))
  ).slice(0, MAX_CART_LINES);
}

export async function getGuestCart(storeId: string): Promise<CartItem[]> {
  const raw = (await cookies()).get(cartCookieName(storeId))?.value;
  return raw ? readCartCookie(raw) : [];
}

const cartCookieOptions = () => ({ httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 });

export async function saveGuestCart(storeId: string, items: CartItem[]): Promise<void> {
  (await cookies()).set(cartCookieName(storeId), writeCartCookie(items), cartCookieOptions());
}

/** The code the shopper typed. It is checked again on every view (SF-CART-14). */
const couponCookieName = (storeId: string) => `shopit_coupon_${storeId}`;
export async function getCoupon(storeId: string): Promise<string | null> {
  return (await cookies()).get(couponCookieName(storeId))?.value || null;
}
export async function saveCoupon(storeId: string, code: string | null): Promise<void> {
  const jar = await cookies();
  if (code) jar.set(couponCookieName(storeId), code, cartCookieOptions());
  else jar.delete(couponCookieName(storeId));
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
    seenPriceInPaise: item.seenPriceInPaise ?? undefined,
    ...withExtras({ optionIds: item.optionIds, note: item.note ?? "" }),
  }));
}

async function getOrCreateCustomerCart(storeId: string, customerId: string) {
  return prisma.cart.upsert({
    where: { storeId_customerId: { storeId, customerId } },
    create: { storeId, customerId },
    update: {},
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

/** Changes the active bag. For customers under a lock, so two quick clicks both count. False: the browser cannot hold more. */
export async function updateCart(storeId: string, change: (items: CartItem[]) => CartItem[]): Promise<boolean> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (!shopper) {
    const before = await getGuestCart(storeId);
    const after = change(before);
    if (after.length > before.length && writeCartCookie(after).length > MAX_COOKIE) return false;
    await saveGuestCart(storeId, after);
    return true;
  }

  const cart = await getOrCreateCustomerCart(storeId, shopper.id);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "Cart" WHERE id = ${cart.id} FOR UPDATE`;
    const rows = await tx.cartItem.findMany({ where: { cartId: cart.id }, orderBy: { createdAt: "asc" } });
    const next = change(rows.map((r) => ({ productId: r.productId, variantId: r.variantId ?? undefined, quantity: r.quantity, seenPriceInPaise: r.seenPriceInPaise ?? undefined, ...withExtras({ optionIds: r.optionIds, note: r.note ?? "" }) }))).slice(0, MAX_CART_LINES);
    const keys = next.map(itemKey);
    await tx.cartItem.deleteMany({ where: { cartId: cart.id, lineKey: { notIn: keys } } });
    for (const [i, item] of next.entries()) {
      const data = { quantity: item.quantity, seenPriceInPaise: item.seenPriceInPaise ?? null };
      await tx.cartItem.upsert({
        where: { cartId_lineKey: { cartId: cart.id, lineKey: keys[i] } },
        create: { cartId: cart.id, lineKey: keys[i], productId: item.productId, variantId: item.variantId ?? null, optionIds: item.optionIds ?? [], note: item.note ?? null, ...data },
        update: data,
      });
    }
  });
  return true;
}

/** Clears both DB cart (if authenticated) and guest cookie. */
export async function clearCart(storeId: string): Promise<void> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (shopper) {
    await clearCustomerCart(storeId, shopper.id);
  }
  await clearGuestCart(storeId);
  await saveCoupon(storeId, null);
}

/**
 * Pure helper to merge guest cart lines into existing DB cart lines (sums quantities, capped).
 */
export function mergeCartLines(existing: CartItem[], guest: CartItem[]): CartItem[] {
  const map = new Map<string, CartItem>();
  for (const item of existing) {
    const key = itemKey(item);
    map.set(key, { ...item, quantity: Math.min(99, item.quantity) });
  }
  for (const item of guest) {
    const key = itemKey(item);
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
      ...withExtras({ optionIds: r.optionIds, note: r.note ?? "" }),
    }));
    const { settings } = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { settings: true } });
    const { maxPerItem } = readCheckoutSettings(settings);
    const inStock = (item: CartItem) => {
      const product = validProducts.find((p) => p.id === item.productId);
      if (!product || !product.trackInventory || product.continueSellingOutOfStock) return Math.min(item.quantity, maxPerItem);
      const stock = item.variantId ? (product.variants.find((v) => v.id === item.variantId)?.inventory ?? 0) : product.inventory;
      return Math.min(item.quantity, maxPerItem, Math.max(1, stock));
    };
    // Both bags together must not promise more than there is (AU-CUS-09).
    const merged = mergeCartLines(existing, validGuestItems).map((item) => ({ ...item, quantity: inStock(item) }));

    await prisma.$transaction(async (tx) => {
      for (const item of merged) {
        const lineKey = itemKey(item);
        await tx.cartItem.upsert({
          where: { cartId_lineKey: { cartId: cart.id, lineKey } },
          create: {
            cartId: cart.id,
            lineKey,
            productId: item.productId,
            variantId: item.variantId ?? null,
            optionIds: item.optionIds ?? [],
            note: item.note ?? null,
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
