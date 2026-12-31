/**
 * The one rule for "can this be bought?" (C0 / N-1, AC-VAR-01, SF-CART-05, SF-CART-13).
 * Product page, bag, checkout, manual orders, stock service and feeds all use it, so a
 * variant the merchant removed can never be sold through a path that forgot to check.
 */

/** Products shoppers may see. Always combine with `storeId`. */
export const SELLABLE_PRODUCT_WHERE = { isActive: true, deletedAt: null } as const;

/** Prisma `include`/`select` argument that loads only variants that are for sale. */
export const SELLABLE_VARIANTS = {
  where: { isActive: true },
  orderBy: { sortOrder: "asc" },
} as const;

export type SellableIssue = "NOT_AVAILABLE" | "NOT_LAUNCHED" | "SOLD_OUT_TODAY" | "CHOOSE_OPTIONS";

export const SELLABLE_MESSAGES: Record<SellableIssue, string> = {
  NOT_AVAILABLE: "This item is no longer available.",
  NOT_LAUNCHED: "This item is not on sale yet.",
  SOLD_OUT_TODAY: "This is sold out for today.",
  CHOOSE_OPTIONS: "Please choose an option, such as size or colour.",
};

type VariantLike = {
  id: string;
  isActive: boolean;
  inventory: number;
  priceInPaise: number | null;
  priceAdjustmentInPaise: number;
};

type ProductLike<V extends VariantLike> = {
  isActive: boolean;
  deletedAt: Date | null;
  /** Shown before this time, sold after it. */
  launchAt?: Date | null;
  soldOutUntil?: Date | null;
  priceInPaise: number;
  variants: V[];
};

export type SellableLine<V> =
  | { ok: true; variant: V | undefined; unitPriceInPaise: number }
  | { ok: false; issue: SellableIssue };

export function resolveSellableLine<V extends VariantLike>(
  product: ProductLike<V> | null | undefined,
  variantId?: string | null
): SellableLine<V> {
  if (!product || !product.isActive || product.deletedAt) return { ok: false, issue: "NOT_AVAILABLE" };
  if (product.launchAt && product.launchAt > new Date()) return { ok: false, issue: "NOT_LAUNCHED" };
  if (product.soldOutUntil && product.soldOutUntil > new Date()) return { ok: false, issue: "SOLD_OUT_TODAY" };

  if (variantId) {
    const variant = product.variants.find((v) => v.id === variantId && v.isActive);
    if (!variant) return { ok: false, issue: "NOT_AVAILABLE" };
    return {
      ok: true,
      variant,
      unitPriceInPaise: variant.priceInPaise ?? product.priceInPaise + variant.priceAdjustmentInPaise,
    };
  }

  if (product.variants.some((v) => v.isActive)) return { ok: false, issue: "CHOOSE_OPTIONS" };
  return { ok: true, variant: undefined, unitPriceInPaise: product.priceInPaise };
}

/** True when at least one thing a shopper can choose is in stock. */
export function isProductInStock(product: {
  trackInventory: boolean;
  continueSellingOutOfStock?: boolean;
  inventory: number;
  variants: Array<{ isActive: boolean; inventory: number }>;
}): boolean {
  if (!product.trackInventory || product.continueSellingOutOfStock) return true;
  const active = product.variants.filter((v) => v.isActive);
  return active.length > 0 ? active.some((v) => v.inventory > 0) : product.inventory > 0;
}
