"use server";

import { revalidatePath } from "next/cache";
import { cartLineKey, clearCart, getCart, getCoupon, itemKey, MAX_CART_LINES, saveCoupon, updateCart, type CartItem } from "@/lib/cart";
import { cleanNote, MAX_CHOICES } from "@/lib/catalog/choices";
import { checkItems, type BagLine } from "@/lib/checkout/bag";
import { storefrontPath } from "@/lib/storefront-url";
import { quoteBag, type QuoteStore } from "@/lib/checkout/quote";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import type { TrackItem } from "@/lib/tracking/events";
import { parseIntegerInRange } from "@/lib/validation";
import { recordVisit } from "@/lib/visits";

/** `notice` is good news with a change in it, such as "Only 2 left". */
export type CartActionResult = { error: string | null; notice?: string; added?: TrackItem };

const readId = (value: FormDataEntryValue | null) => (typeof value === "string" && value ? value : undefined);
const same = (item: CartItem, key: string) => itemKey(item) === key;
/** Choices and note as the page sends them; unknown ids are refused by the check of the bag. */
const readExtras = (form?: FormData): Pick<CartItem, "optionIds" | "note"> => {
  const optionIds = String(form?.get("optionIds") ?? "").split(",").map((id) => id.trim()).filter((id) => /^[A-Za-z0-9_-]{1,40}$/.test(id)).slice(0, MAX_CHOICES).sort();
  const note = cleanNote(form?.get("note"));
  return { ...(optionIds.length ? { optionIds } : {}), ...(note ? { note } : {}) };
};

/** The server decides about price and stock, whatever the page showed (SF-CART-04). */
export async function addToCartAction(subdomainParam: string, productId: string, formData: FormData): Promise<CartActionResult> {
  const target = await getActionStore(subdomainParam);
  if (!target) return { error: STORE_UNAVAILABLE };
  const { store, storeId, path } = target;
  const quantity = parseIntegerInRange(formData.get("quantity") ?? 1, 1, 99);
  if (quantity === null) return { error: "Choose a quantity between 1 and 99." };

  const variantId = readId(formData.get("variantId"));
  const extras = readExtras(formData);
  const key = cartLineKey(productId, variantId, extras);
  const items = await getCart(storeId);
  const inBag = items.find((i) => same(i, key))?.quantity ?? 0;
  if (inBag === 0 && items.length >= MAX_CART_LINES) return { error: `Your bag can hold ${MAX_CART_LINES} different items.` };

  // The same item with other choices takes from the same stock.
  const siblings = items.filter((i) => i.productId === productId && i.variantId === variantId && !same(i, key));
  const { lines, unavailable } = await checkItems(store, [...siblings, { productId, variantId, ...extras, quantity: inBag + quantity }]);
  const line = lines.find((l) => l.key === key);
  if (!line) return { error: unavailable.find((u) => u.key === key)?.message ?? "This item is no longer available." };
  if (line.quantity <= inBag) return { error: `You can buy up to ${line.max} of this item, and they are in your bag already.` };

  const saved = await updateCart(storeId, (current) => {
    const now = current.find((i) => same(i, key))?.quantity ?? 0;
    const next: CartItem = { productId, variantId, ...extras, quantity: Math.min(line.max, now + quantity), seenPriceInPaise: line.unitPriceInPaise };
    return now > 0 ? current.map((i) => (same(i, key) ? next : i)) : [...current, next];
  });
  if (!saved) return { error: "Your bag is full. Place this order first, or sign in to add more." };
  if (!target.isPreview) await recordVisit(storeId, "ADD_TO_CART", productId);
  revalidatePath(path, "layout");
  const added: TrackItem = { id: variantId ?? productId, name: line.name, variant: line.label, priceInPaise: line.unitPriceInPaise, quantity: line.quantity - inBag };
  return { error: null, added, ...(line.quantity < inBag + quantity ? { notice: `You can buy up to ${line.max} of this item. We've added what we could.` } : {}) };
}

export async function setCartItemQuantityAction(subdomainParam: string, productId: string, variantId: string | undefined, formData: FormData): Promise<CartActionResult> {
  const target = await getActionStore(subdomainParam);
  if (!target) return { error: STORE_UNAVAILABLE };
  const { store, storeId, path } = target;
  const quantity = parseIntegerInRange(formData.get("quantity") ?? 0, 0, 99);
  if (quantity === null) return { error: "Choose a quantity between 0 and 99." };

  const extras = readExtras(formData);
  const key = cartLineKey(productId, variantId, extras);
  let result: CartActionResult = { error: null };
  let next: CartItem | null = null;
  if (quantity > 0) {
    const siblings = (await getCart(storeId)).filter((i) => i.productId === productId && i.variantId === variantId && !same(i, key));
    const { lines, unavailable } = await checkItems(store, [...siblings, { productId, variantId, ...extras, quantity }]);
    const line = lines.find((l) => l.key === key);
    if (!line) return { error: unavailable.find((u) => u.key === key)?.message ?? "This item is no longer available." };
    next = { productId, variantId, ...extras, quantity: line.quantity, seenPriceInPaise: line.unitPriceInPaise };
    if (line.quantity < quantity) result = { error: null, notice: `You can buy up to ${line.max} of this item.` };
  }
  await updateCart(storeId, (items) => (next ? (items.some((i) => same(i, key)) ? items.map((i) => (same(i, key) ? next : i)) : [...items, next]) : items.filter((i) => !same(i, key))));
  revalidatePath(path, "layout");
  return result;
}

export async function removeFromCartAction(subdomainParam: string, productId: string, variantId: string | undefined, formData?: FormData): Promise<void> {
  const target = await getActionStore(subdomainParam);
  if (!target) return;
  const key = cartLineKey(productId, variantId, readExtras(formData));
  await updateCart(target.storeId, (items) => items.filter((i) => !same(i, key)));
  revalidatePath(target.path, "layout");
}

export type BagView = { lines: (Pick<BagLine, "key" | "productId" | "variantId" | "optionIds" | "note" | "name" | "label" | "imageUrl" | "imageAlt" | "unitPriceInPaise" | "quantity" | "max"> & { href: string })[]; itemsInPaise: number; hasProblems: boolean };

/** The bag of this browser for the panel at the side; prices and stock as they are now. */
export async function getBagAction(subdomainParam: string): Promise<BagView> {
  const target = await getActionStore(subdomainParam);
  if (!target) return { lines: [], itemsInPaise: 0, hasProblems: false };
  const bag = await checkItems(target.store, await getCart(target.storeId));
  return {
    lines: bag.lines.map(({ key, productId, variantId, optionIds, note, name, label, imageUrl, imageAlt, unitPriceInPaise, quantity, max, slug }) => ({
      key, productId, variantId, optionIds, note, name, label, imageUrl, imageAlt, unitPriceInPaise, quantity, max, href: storefrontPath(subdomainParam, `/products/${slug}${variantId ? `?variant=${variantId}` : ""}`),
    })),
    itemsInPaise: bag.lines.reduce((sum, l) => sum + l.unitPriceInPaise * l.quantity, 0),
    hasProblems: bag.unavailable.length > 0 || bag.notices.length > 0,
  };
}

/** The shopper has seen the messages about changed prices and lowered numbers: keep the new state. */
export async function acknowledgeBagAction(subdomainParam: string): Promise<void> {
  const target = await getActionStore(subdomainParam);
  if (!target) return;
  const { lines } = await checkItems(target.store, await getCart(target.storeId));
  await updateCart(target.storeId, (items) =>
    items.map((item) => {
      const line = lines.find((l) => same(item, l.key));
      return line ? { ...item, quantity: Math.min(item.quantity, line.max), seenPriceInPaise: line.unitPriceInPaise } : item;
    })
  );
}

export async function clearCartAction(subdomainParam: string): Promise<void> {
  const target = await getActionStore(subdomainParam);
  if (!target) return;
  await clearCart(target.storeId);
  revalidatePath(target.path, "layout");
}

const buyerOf = async (storeId: string) => {
  const shopper = await getAuthenticatedShopper(storeId);
  return { customerId: shopper?.id ?? null, email: shopper?.emailNormalized ?? null, phone: shopper?.phone ?? null };
};

/** Keeps a code with the bag when it can be used on the bag as it is now (B-19: no amounts from the browser). */
export async function applyCouponAction(subdomainParam: string, rawCode: string): Promise<CartActionResult> {
  const target = await getActionStore(subdomainParam);
  if (!target) return { error: STORE_UNAVAILABLE };
  const { storeId } = target;
  const code = String(rawCode).trim().toUpperCase();
  if (!code) return { error: "Enter a code." };
  if (!/^[A-Z0-9_-]{1,50}$/.test(code)) return { error: "This code can't be used on this order." };
  if (!(await allowAttempt(`coupon:${storeId}`, { limit: 20, windowSeconds: 600 }))) return { error: TOO_MANY };
  const store: QuoteStore = target.store;
  const quote = await quoteBag(store, await checkItems(store, await getCart(storeId)), { code, buyer: await buyerOf(storeId) });
  if (quote.couponError) return { error: quote.couponError };
  await saveCoupon(storeId, code);
  revalidatePath(target.path, "layout");
  return { error: null, ...(quote.couponNote ? { notice: quote.couponNote } : {}) };
}

export async function removeCouponAction(subdomainParam: string): Promise<void> {
  const target = await getActionStore(subdomainParam);
  if (!target || !(await getCoupon(target.storeId))) return;
  await saveCoupon(target.storeId, null);
  revalidatePath(target.path, "layout");
}
