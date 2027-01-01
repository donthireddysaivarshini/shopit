import { generateVariantMatrixCombinations } from "@/lib/catalog";
import { combinationKey } from "@/lib/catalog/variant-diff";

/** What the options part of the product form works with, without anything of the browser in it. */
export type OptionDraft = {
  name: string;
  values: string[];
  /** Colours and saved ids by the value in small letters. An id lets a value change its name and stay the same. */
  swatches: Record<string, string>;
  id?: string;
  valueIds?: Record<string, string>;
};
export type VariantRow = {
  /** Set for choices that are already saved; their stock is changed on the stock page. */
  id?: string;
  optionValues: Record<string, string>;
  /** Empty: the price of the product, also when that changes later. */
  priceRupees: string;
  mrpRupees: string;
  inventory: string;
  sku: string;
  barcode: string;
  isActive: boolean;
};
export const titleOf = (row: VariantRow) => Object.values(row.optionValues).join(" / ");

const LETTER_SIZES = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "5XL", "6XL", "FREE SIZE"];
/** Letter sizes in the order people expect; anything else stays as typed. */
export function sortSizes(values: string[]): string[] {
  const place = (v: string) => LETTER_SIZES.indexOf(v.toUpperCase());
  return values.every((v) => place(v) >= 0) ? [...values].sort((a, b) => place(a) - place(b)) : values;
}

/** Splits typed or pasted text; a value that exists already is not added twice. */
export function addValues(values: string[], text: string): string[] {
  const known = new Map(values.map((v) => [v.toLowerCase(), v]));
  for (const part of text.split(",")) {
    const value = part.trim().replace(/\s+/g, " ").slice(0, 40);
    if (value && !known.has(value.toLowerCase())) known.set(value.toLowerCase(), value);
  }
  return [...known.values()];
}

const COLOURS: Record<string, string> = {
  black: "#1a1a1a", white: "#ffffff", "off white": "#f7f3e8", cream: "#f5ead0", ivory: "#f8f4e3", beige: "#dcc9a6", grey: "#8a8a8a", gray: "#8a8a8a", silver: "#c0c0c0", gold: "#c9a227", red: "#c62828", maroon: "#6d1a2d",
  wine: "#5e1f33", burgundy: "#6b1c33", pink: "#e98bb0", "rani pink": "#c2186b", rani: "#c2186b", peach: "#f6bd9e", orange: "#ef7d1a", rust: "#a5492a", yellow: "#f2c62f", mustard: "#c8892b", green: "#2e7d43", olive: "#75803f",
  "bottle green": "#12472f", mint: "#a9dcc3", teal: "#12777a", turquoise: "#2fb5b5", blue: "#2458b8", "sky blue": "#86bfe8", navy: "#1c2a4d", "navy blue": "#1c2a4d", indigo: "#33407f", purple: "#6a3a93", lavender: "#b9a5dc", violet: "#6f3fa0", brown: "#6f4a2f", tan: "#c39b6a", coffee: "#4d3426",
};
/** The colour shown for a well-known name, so nobody has to choose it by hand. */
export const colourOf = (name: string): string | undefined => COLOURS[name.trim().toLowerCase()];

/** Another name for an option is not another product: the rows stay the same. */
export const renameOption = (rows: VariantRow[], from: string, to: string): VariantRow[] =>
  rows.map((row) => ({ ...row, optionValues: Object.fromEntries(Object.entries(row.optionValues).map(([name, value]) => [name === from ? to : name, value])) }));

/** Another name for one value. Null when the name is empty or taken. Its colour and id move along. */
export function renameValue(option: OptionDraft, from: string, to: string): OptionDraft | null {
  const name = to.trim().replace(/\s+/g, " ").slice(0, 40);
  const [old, key] = [from.toLowerCase(), name.toLowerCase()];
  if (!name || name.includes(",") || option.values.some((v) => v !== from && v.toLowerCase() === key)) return null;
  const move = (map: Record<string, string> = {}) => Object.fromEntries(Object.entries(map).flatMap(([k, v]) => (k === old ? [[key, v]] : k === key ? [] : [[k, v]])));
  return { ...option, values: option.values.map((v) => (v === from ? name : v)), swatches: move(option.swatches), valueIds: move(option.valueIds) };
}
export const renameRowValue = (rows: VariantRow[], option: string, from: string, to: string): VariantRow[] =>
  rows.map((row) => (row.optionValues[option] === from ? { ...row, optionValues: { ...row.optionValues, [option]: to } } : row));

const wordsOf = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
/** "Red front.jpg" shows Red. Sizes are left out: an "s" or "l" in a file name means nothing. */
export function choicesInFileName(fileName: string, options: { name: string; values: string[] }[]): Record<string, string> {
  const text = wordsOf(fileName.replace(/\.[a-z0-9]+$/i, ""));
  return Object.fromEntries(
    options.filter((o) => !/size/i.test(o.name)).flatMap((o) => {
      // The longest name wins: "Non-Feeding" before "Feeding", "Navy Blue" before "Blue".
      const found = o.values.filter((v) => wordsOf(v).trim() && text.includes(wordsOf(v))).sort((a, b) => b.length - a.length)[0];
      return found ? [[o.name, found]] : [];
    })
  );
}

/**
 * One row for each combination. Known combinations keep their id, price, stock and codes. When a second
 * option is added, "S" becomes "S / Black" (its first value) instead of a new piece without stock.
 */
export function buildRows(options: OptionDraft[], known: VariantRow[]): { rows: VariantRow[]; error: string | null } {
  const { combos, error } = generateVariantMatrixCombinations(options.map((o) => ({ name: o.name, values: o.values })));
  if (error) return { rows: [], error };
  const byKey = new Map([...known].reverse().map((row) => [combinationKey(row.optionValues), row]));
  return {
    error: null,
    rows: combos.map(({ optionValues }) => {
      const before = () => {
        const added = options.find((o) => optionValues[o.name] !== undefined && optionValues[o.name] === o.values[0] && byKey.has(combinationKey(Object.fromEntries(Object.entries(optionValues).filter(([name]) => name !== o.name)))));
        return added && byKey.get(combinationKey(Object.fromEntries(Object.entries(optionValues).filter(([name]) => name !== added.name))));
      };
      const old = byKey.get(combinationKey(optionValues)) ?? before();
      return old ? { ...old, optionValues } : { optionValues, priceRupees: "", mrpRupees: "", inventory: "0", sku: "", barcode: "", isActive: true };
    }),
  };
}

export type Scope = { option: string; value: string } | null;
export const inScope = (row: VariantRow, scope: Scope) => scope === null || row.optionValues[scope.option] === scope.value;

/** Changes all rows, or only those of one size or colour. Stock of saved rows never changes here. */
export function changeRows(rows: VariantRow[], scope: Scope, change: { price?: string; stock?: string; isActive?: boolean }): VariantRow[] {
  return rows.map((row) =>
    !inScope(row, scope)
      ? row
      : {
          ...row,
          ...(change.price ? { priceRupees: change.price } : {}),
          ...(change.stock && !row.id ? { inventory: change.stock } : {}),
          ...(change.isActive === undefined ? {} : { isActive: change.isActive }),
        }
  );
}

const code = (text: string, length: number) => text.normalize("NFKD").replace(/[^a-z0-9 ]/gi, "").trim().split(/\s+/).map((w) => w.slice(0, length)).join("").toUpperCase();
/** Short codes like "INDKUR-BLA-M" for the rows without one. */
export function fillSkus(rows: VariantRow[], productName: string): VariantRow[] {
  const used = new Set(rows.map((r) => r.sku.toLowerCase()).filter(Boolean));
  return rows.map((row) => {
    if (row.sku) return row;
    const base = [code(productName, 3).slice(0, 9) || "ITEM", ...Object.values(row.optionValues).map((v) => code(v, 3).slice(0, 6) || "X")].join("-");
    let sku = base;
    for (let n = 2; used.has(sku.toLowerCase()); n++) sku = `${base}-${n}`;
    used.add(sku.toLowerCase());
    return { ...row, sku };
  });
}
