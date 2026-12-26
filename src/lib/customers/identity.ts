export function normalizeCustomerEmail(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned.length > 254) return null;
  // Simple strict RFC-practical check without ReDoS risk
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) return null;
  return cleaned;
}

/**
 * Guarantees store-scoped customer identity separation (ADR-004, AC-CUS-01):
 * identical email addresses on Store A and Store B produce distinct scope keys.
 */
export function buildCustomerScopeKey(storeId: string, normalizedEmail: string): string {
  const sid = storeId.trim();
  if (!sid) throw new Error("storeId is required for customer scoping.");
  return `${sid}::${normalizedEmail.trim().toLowerCase()}`;
}

export type MergeableCartItem = {
  productId: string;
  variantId: string | null;
  quantity: number;
};

/**
 * Merges guest cart lines into a logged-in customer's cart deterministically,
 * summing duplicate (productId, variantId) lines and capping quantity safely.
 */
export function mergeGuestCartItems(
  guestItems: MergeableCartItem[],
  accountItems: MergeableCartItem[],
  maxPerLine = 99
): MergeableCartItem[] {
  const byKey = new Map<string, MergeableCartItem>();

  for (const item of [...accountItems, ...guestItems]) {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) continue;
    const key = `${item.productId}::${item.variantId ?? "BASE"}`;
    const existing = byKey.get(key);
    const nextQty = Math.min(maxPerLine, (existing?.quantity ?? 0) + Math.floor(item.quantity));
    byKey.set(key, {
      productId: item.productId,
      variantId: item.variantId,
      quantity: nextQty,
    });
  }

  return Array.from(byKey.values());
}

/**
 * Merges guest wishlist product IDs into the account wishlist without duplicates.
 */
export function mergeGuestWishlist(guestProductIds: string[], accountProductIds: string[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const id of [...accountProductIds, ...guestProductIds]) {
    const cleaned = id.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    merged.push(cleaned);
  }
  return merged;
}
