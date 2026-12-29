"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import {
  getGuestCart,
  saveGuestCart,
  clearCart,
  cartLineKey,
  upsertCustomerCartItem,
  setCustomerCartItemQuantity,
  type CartItem,
} from "@/lib/cart";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { parseIntegerInRange } from "@/lib/validation";
import { resolveSellableLine, SELLABLE_MESSAGES } from "@/lib/catalog/sellable";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";

export type CartActionResult = { error: string | null };

/** Loads the product inside this store and applies the shared "can be bought" rule. */
async function checkSellable(storeId: string, productId: string, variantId: string | undefined) {
  const product = await prisma.product.findFirst({
    where: { id: productId, storeId },
    include: { variants: true },
  });
  return resolveSellableLine(product, variantId);
}

function upsertItem(
  items: CartItem[],
  productId: string,
  variantId: string | undefined,
  deltaQuantity: number
): CartItem[] {
  const key = cartLineKey(productId, variantId);
  const existing = items.find((item) => cartLineKey(item.productId, item.variantId) === key);
  if (existing) {
    const nextQuantity = Math.min(99, existing.quantity + deltaQuantity);
    if (nextQuantity <= 0) {
      return items.filter((item) => cartLineKey(item.productId, item.variantId) !== key);
    }
    return items.map((item) =>
      cartLineKey(item.productId, item.variantId) === key ? { ...item, quantity: nextQuantity } : item
    );
  }
  if (deltaQuantity <= 0) return items;
  return [...items, { productId, variantId, quantity: Math.min(99, deltaQuantity) }];
}

export async function addToCartAction(
  subdomainParam: string,
  productId: string,
  formData: FormData
): Promise<CartActionResult> {
  const target = await getActionStore(subdomainParam);
  if (!target) return { error: STORE_UNAVAILABLE };
  const { storeId, path } = target;

  const quantity = parseIntegerInRange(formData.get("quantity") ?? 1, 1, 99);
  if (quantity === null) return { error: "Choose a quantity between 1 and 99." };

  const rawVariantId = formData.get("variantId");
  const variantId = typeof rawVariantId === "string" && rawVariantId ? rawVariantId : undefined;

  const line = await checkSellable(storeId, productId, variantId);
  if (!line.ok) return { error: SELLABLE_MESSAGES[line.issue] };

  const shopper = await getAuthenticatedShopper(storeId);
  if (shopper) {
    await upsertCustomerCartItem(storeId, shopper.id, productId, variantId, quantity);
  } else {
    const items = await getGuestCart(storeId);
    await saveGuestCart(storeId, upsertItem(items, productId, variantId, quantity));
  }

  revalidatePath(`${path}/cart`);
  revalidatePath(path);
  return { error: null };
}

export async function setCartItemQuantityAction(
  subdomainParam: string,
  productId: string,
  variantId: string | undefined,
  formData: FormData
): Promise<void> {
  const target = await getActionStore(subdomainParam);
  if (!target) return;
  const { storeId, path } = target;

  const quantity = parseIntegerInRange(formData.get("quantity") ?? 0, 0, 99);
  if (quantity === null) return;

  if (quantity > 0) {
    const line = await checkSellable(storeId, productId, variantId);
    if (!line.ok) return;
  }

  const shopper = await getAuthenticatedShopper(storeId);
  if (shopper) {
    await setCustomerCartItemQuantity(storeId, shopper.id, productId, variantId, quantity);
  } else {
    const key = cartLineKey(productId, variantId);
    const items = await getGuestCart(storeId);
    const filtered = items.filter((item) => cartLineKey(item.productId, item.variantId) !== key);
    const next = quantity > 0 ? [...filtered, { productId, variantId, quantity }] : filtered;
    await saveGuestCart(storeId, next);
  }

  revalidatePath(`${path}/cart`);
}

export async function removeFromCartAction(
  subdomainParam: string,
  productId: string,
  variantId: string | undefined,
  _formData: FormData
): Promise<void> {
  const target = await getActionStore(subdomainParam);
  if (!target) return;
  const { storeId, path } = target;

  void _formData;
  const shopper = await getAuthenticatedShopper(storeId);
  if (shopper) {
    await setCustomerCartItemQuantity(storeId, shopper.id, productId, variantId, 0);
  } else {
    const key = cartLineKey(productId, variantId);
    const items = await getGuestCart(storeId);
    await saveGuestCart(
      storeId,
      items.filter((item) => cartLineKey(item.productId, item.variantId) !== key)
    );
  }

  revalidatePath(`${path}/cart`);
}

export async function clearCartAction(subdomainParam: string): Promise<void> {
  const target = await getActionStore(subdomainParam);
  if (!target) return;
  const { storeId, path } = target;

  await clearCart(storeId);
  revalidatePath(`${path}/cart`);
  revalidatePath(path);
}
