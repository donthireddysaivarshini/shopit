export type ExistingVariantRef = {
  id: string;
  title: string;
  sku: string | null;
  isActive: boolean;
};

export type IncomingVariantInput = {
  title: string;
  optionValues: Record<string, string>;
  optionName: string;
  optionValue: string;
  priceInPaise: number;
  mrpInPaise: number | null;
  priceAdjustmentInPaise: number;
  inventory: number;
  sku: string | null;
  sortOrder: number;
};

export type VariantDiffPlan = {
  toUpdate: Array<{ id: string; data: IncomingVariantInput & { isActive: true } }>;
  toCreate: Array<IncomingVariantInput & { isActive: true }>;
  toDeactivateIds: string[];
};

/**
 * Computes a stable in-place diff between existing ProductVariant rows and
 * incoming form rows so variant IDs are preserved across product edits
 * (preventing broken CartItem / StockReservation / Order references).
 */
export function planVariantDiff(
  existing: ExistingVariantRef[],
  incoming: IncomingVariantInput[]
): VariantDiffPlan {
  const byTitle = new Map<string, ExistingVariantRef>();
  const bySku = new Map<string, ExistingVariantRef>();

  for (const row of existing) {
    byTitle.set(row.title.trim().toLowerCase(), row);
    if (row.sku && row.sku.trim()) {
      bySku.set(row.sku.trim().toLowerCase(), row);
    }
  }

  const matchedIds = new Set<string>();
  const toUpdate: VariantDiffPlan["toUpdate"] = [];
  const toCreate: VariantDiffPlan["toCreate"] = [];

  for (const item of incoming) {
    const titleKey = item.title.trim().toLowerCase();
    const skuKey = item.sku?.trim().toLowerCase() ?? "";

    let match = byTitle.get(titleKey);
    if (!match && skuKey) {
      const skuCandidate = bySku.get(skuKey);
      if (skuCandidate && !matchedIds.has(skuCandidate.id)) {
        match = skuCandidate;
      }
    }

    if (match && !matchedIds.has(match.id)) {
      matchedIds.add(match.id);
      toUpdate.push({ id: match.id, data: { ...item, isActive: true } });
    } else {
      toCreate.push({ ...item, isActive: true });
    }
  }

  const toDeactivateIds = existing
    .filter((row) => !matchedIds.has(row.id) && row.isActive)
    .map((row) => row.id);

  return { toUpdate, toCreate, toDeactivateIds };
}
