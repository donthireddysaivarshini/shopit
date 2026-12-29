export type ExistingVariantRef = {
  id: string;
  title: string;
  sku: string | null;
  isActive: boolean;
  optionValues?: Record<string, string>;
};

export type IncomingVariantInput = {
  id?: string;
  title: string;
  optionValues: Record<string, string>;
  optionName: string;
  optionValue: string;
  priceInPaise: number;
  mrpInPaise: number | null;
  priceAdjustmentInPaise: number;
  inventory: number;
  sku: string | null;
  barcode?: string | null;
  weightGrams?: number | null;
  /** False when the merchant took this combination off sale. */
  isActive?: boolean;
  sortOrder: number;
};

type VariantData = Omit<IncomingVariantInput, "id" | "isActive"> & { isActive: boolean };

export type VariantDiffPlan = {
  toUpdate: Array<{ id: string; data: VariantData }>;
  toCreate: VariantData[];
  toDeactivateIds: string[];
};

/** The same combination, whatever the order or capitals of its options. */
export function combinationKey(optionValues: Record<string, string>): string {
  return Object.entries(optionValues)
    .map(([name, value]) => `${name.trim().toLowerCase()}=${value.trim().toLowerCase()}`)
    .sort()
    .join("|");
}

/**
 * Matches the rows of the product form with the saved variants, so variant ids survive every save
 * (carts, stock holds and orders point at them). The surest sign wins: id, then the combination of
 * options, then the title, then the SKU. Variants missing from the form are taken off sale.
 */
export function planVariantDiff(existing: ExistingVariantRef[], incoming: IncomingVariantInput[]): VariantDiffPlan {
  const matchOf = new Map<IncomingVariantInput, string>();
  const taken = new Set<string>();
  const same = (a: string | null | undefined, b: string | null | undefined) =>
    Boolean(a?.trim()) && a!.trim().toLowerCase() === b?.trim().toLowerCase();

  const signs: ((item: IncomingVariantInput, row: ExistingVariantRef) => boolean)[] = [
    (item, row) => item.id === row.id,
    (item, row) => Boolean(row.optionValues) && combinationKey(item.optionValues) === combinationKey(row.optionValues!),
    (item, row) => same(item.title, row.title),
    (item, row) => same(item.sku, row.sku),
  ];
  for (const matches of signs) {
    for (const item of incoming) {
      if (matchOf.has(item)) continue;
      const row = existing.find((candidate) => !taken.has(candidate.id) && matches(item, candidate));
      if (!row) continue;
      matchOf.set(item, row.id);
      taken.add(row.id);
    }
  }

  const plan: VariantDiffPlan = {
    toUpdate: [],
    toCreate: [],
    toDeactivateIds: existing.filter((row) => !taken.has(row.id) && row.isActive).map((row) => row.id),
  };
  for (const item of incoming) {
    const { id: _id, ...rest } = item;
    void _id;
    const data = { ...rest, isActive: item.isActive ?? true };
    const matched = matchOf.get(item);
    if (matched) plan.toUpdate.push({ id: matched, data });
    else plan.toCreate.push(data);
  }
  return plan;
}
