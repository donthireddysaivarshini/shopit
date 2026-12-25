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
  storeId: string,
  subdomainParam: string,
  productId: string,
  formData: FormData
): Promise<void> {
  const quantity = parseIntegerInRange(formData.get("quantity") ?? 1, 1, 99);
  if (quantity === null) return;

  const rawVariantId = formData.get("variantId");
  const variantId = typeof rawVariantId === "string" && rawVariantId ? rawVariantId : undefined;

  const product = await prisma.product.findFirst({
    where: { id: productId, storeId, isActive: true, deletedAt: null },
    select: {
      id: true,
      variants: variantId ? { where: { id: variantId }, select: { id: true } } : false,
    },
  });
  if (!product) return;
  if (variantId && (!Array.isArray(product.variants) || product.variants.length === 0)) return;

  const shopper = await getAuthenticatedShopper(storeId);
  if (shopper) {
    await upsertCustomerCartItem(storeId, shopper.id, productId, variantId, quantity);
  } else {
    const items = await getGuestCart(storeId);
    await saveGuestCart(storeId, upsertItem(items, productId, variantId, quantity));
  }

  revalidatePath(`/storefront/${subdomainParam}/cart`);
  revalidatePath(`/storefront/${subdomainParam}`);
}

export async function setCartItemQuantityAction(
  storeId: string,
  subdomainParam: string,
  productId: string,
  variantId: string | undefined,
  formData: FormData
): Promise<void> {
  const quantity = parseIntegerInRange(formData.get("quantity") ?? 0, 0, 99);
  if (quantity === null) return;

  if (quantity > 0) {
    const product = await prisma.product.findFirst({
      where: { id: productId, storeId, isActive: true, deletedAt: null },
      select: { id: true },
    });
    if (!product) return;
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

  revalidatePath(`/storefront/${subdomainParam}/cart`);
}

export async function removeFromCartAction(
  storeId: string,
  subdomainParam: string,
  productId: string,
  variantId: string | undefined,
  _formData: FormData
): Promise<void> {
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

  revalidatePath(`/storefront/${subdomainParam}/cart`);
}

export async function clearCartAction(storeId: string, subdomainParam: string): Promise<void> {
  await clearCart(storeId);
  revalidatePath(`/storefront/${subdomainParam}/cart`);
  revalidatePath(`/storefront/${subdomainParam}`);
}
