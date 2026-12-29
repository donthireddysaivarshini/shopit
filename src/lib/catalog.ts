export type ProductOptionInput = {
  name: string;
  values: string[];
};

export type GeneratedVariantCombo = {
  title: string;
  optionValues: Record<string, string>;
};

export const MAX_VARIANT_COMBINATIONS = 100;

/**
 * Generates a Cartesian product matrix from up to 3 option axes
 * (e.g., Size x Color x Material), preserving existing order and capping at 100 rows.
 */
export function generateVariantMatrixCombinations(
  rawOptions: ProductOptionInput[]
): { combos: GeneratedVariantCombo[]; error: string | null } {
  const cleanOptions = rawOptions
    .slice(0, 3)
    .map((o) => ({
      name: o.name.trim(),
      values: Array.from(new Set(o.values.map((v) => v.trim()).filter(Boolean))),
    }))
    .filter((o) => o.name.length > 0 && o.values.length > 0);

  if (cleanOptions.length === 0) {
    return { combos: [], error: null };
  }

  // Ensure option names are unique (case-insensitive)
  const seenNames = new Set<string>();
  for (const opt of cleanOptions) {
    const key = opt.name.toLowerCase();
    if (seenNames.has(key)) {
      return { combos: [], error: `Duplicate option name "${opt.name}".` };
    }
    seenNames.add(key);
  }

  let acc: Record<string, string>[] = [{}];
  for (const opt of cleanOptions) {
    const next: Record<string, string>[] = [];
    for (const prefix of acc) {
      for (const val of opt.values) {
        next.push({ ...prefix, [opt.name]: val });
        if (next.length > MAX_VARIANT_COMBINATIONS) {
          return {
            combos: [],
            error: `Variant matrix cannot exceed ${MAX_VARIANT_COMBINATIONS} combinations.`,
          };
        }
      }
    }
    acc = next;
  }

  const combos = acc.map((optionValues) => ({
    title: cleanOptions.map((o) => optionValues[o.name]).join(" / "),
    optionValues,
  }));

  return { combos, error: null };
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) on CSV export.
 */
export function escapeCsvCell(raw: string | number | null | undefined): string {
  let str = raw === null || raw === undefined ? "" : String(raw);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
