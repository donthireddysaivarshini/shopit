"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCart, saveCart, clearCart, cartLineKey, type CartItem } from "@/lib/cart";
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

  const items = await getCart(storeId);
  await saveCart(storeId, upsertItem(items, productId, variantId, quantity));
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
      where: { id: productId, storeId, isActive: true },
      select: { id: true },
    });
    if (!product) return;
  }

  const key = cartLineKey(productId, variantId);
  const items = await getCart(storeId);
  const filtered = items.filter((item) => cartLineKey(item.productId, item.variantId) !== key);
  const next = quantity > 0 ? [...filtered, { productId, variantId, quantity }] : filtered;
  await saveCart(storeId, next);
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
  const key = cartLineKey(productId, variantId);
  const items = await getCart(storeId);
  await saveCart(
    storeId,
    items.filter((item) => cartLineKey(item.productId, item.variantId) !== key)
  );
  revalidatePath(`/storefront/${subdomainParam}/cart`);
}

export async function clearCartAction(storeId: string, subdomainParam: string): Promise<void> {
  await clearCart(storeId);
  revalidatePath(`/storefront/${subdomainParam}/cart`);
  revalidatePath(`/storefront/${subdomainParam}`);
}
