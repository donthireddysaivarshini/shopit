export type SmartCollectionRuleSet = {
  tag?: string;
  categoryId?: string;
  minPriceInPaise?: number;
  maxPriceInPaise?: number;
  inStockOnly?: boolean;
};

export type EvaluatableProduct = {
  storeId: string;
  categoryId: string | null;
  priceInPaise: number;
  inventory: number;
  tags?: string[];
  isActive: boolean;
  deletedAt?: Date | null;
};

/**
 * Evaluates automatic/smart collection rules for a single product within the
 * same store (ADR-017). Always rejects cross-store or deleted/inactive products.
 */
export function evaluateSmartCollectionRules(input: {
  collectionStoreId: string;
  product: EvaluatableProduct;
  rules: SmartCollectionRuleSet;
}): boolean {
  const { product, rules } = input;
  if (product.storeId !== input.collectionStoreId) return false;
  if (!product.isActive || product.deletedAt) return false;

  if (rules.categoryId && product.categoryId !== rules.categoryId) {
    return false;
  }
  if (typeof rules.minPriceInPaise === "number" && product.priceInPaise < rules.minPriceInPaise) {
    return false;
  }
  if (typeof rules.maxPriceInPaise === "number" && product.priceInPaise > rules.maxPriceInPaise) {
    return false;
  }
  if (rules.inStockOnly && product.inventory <= 0) {
    return false;
  }
  if (rules.tag && rules.tag.trim()) {
    const targetTag = rules.tag.trim().toLowerCase();
    const tags = (product.tags ?? []).map((t) => t.trim().toLowerCase());
    if (!tags.includes(targetTag)) return false;
  }
  return true;
}
