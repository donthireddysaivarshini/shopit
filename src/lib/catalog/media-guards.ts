/**
 * Safe media deletion guard (ADR-014): blocks deleting a MediaAsset that is
 * still referenced by active products unless force=true is explicitly passed.
 */
export function canDeleteMediaAsset(input: {
  storeId: string;
  assetStoreId: string;
  activeProductReferences: number;
  force?: boolean;
}): { allowed: boolean; reason?: string } {
  if (input.storeId !== input.assetStoreId) {
    return { allowed: false, reason: "Cross-tenant media deletion is forbidden." };
  }
  if (input.activeProductReferences > 0 && !input.force) {
    return {
      allowed: false,
      reason: `Asset is used by ${input.activeProductReferences} active product(s). Unlink it before deleting.`,
    };
  }
  return { allowed: true };
}
