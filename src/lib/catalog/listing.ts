/**
 * Filters, counts and order of product lists (CUSTOMER_STOREFRONT_SPECIFICATION §7). Pure functions on
 * small rows: the database is asked once for the whole list, so the number next to a filter value is
 * always the number of products the shopper gets.
 */
export type ListingVariant = { options: Record<string, string>; price: number; mrp: number | null; available: boolean };
export type ListingRow = {
  id: string;
  price: number;
  mrp: number | null;
  brand: string | null;
  categoryId: string | null;
  publishedAt: number;
  salesCount: number;
  /** A product without variants can be bought. */
  available: boolean;
  /** Only variants that are for sale. */
  variants: ListingVariant[];
  /** Values of custom fields with a fixed list, by key. */
  fields: Record<string, string>;
};

export const LISTING_SORTS = ["featured", "newest", "best-selling", "price-asc", "price-desc", "relevance"] as const;
export type ListingSort = (typeof LISTING_SORTS)[number];

export type ListingFilters = {
  /** Chosen values by group: "size", "color", "opt_fabric", "brand", "category", "cf_occasion". */
  values: Record<string, string[]>;
  minPaise: number | null;
  maxPaise: number | null;
  inStock: boolean;
  onSale: boolean;
  sort: ListingSort | null;
  page: number;
};

export type SearchParams = Record<string, string | string[] | undefined>;

const GROUP_PARAM = /^(size|color|brand|category|opt_[a-z0-9-]{1,40}|cf_[A-Za-z0-9_-]{1,60})$/;
const MAX_VALUES = 20;
const key = (text: string) => text.trim().toLowerCase();

/** "Colour" and "Color" are one filter; "Size" is another; the rest are named after the option. */
export function optionGroup(optionName: string): string {
  const name = key(optionName);
  if (/^colou?rs?$/.test(name)) return "color";
  if (/^sizes?$/.test(name)) return "size";
  return `opt_${name.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)}`;
}

/** Wrong values are left out, never an error (§7.1). */
export function parseListingParams(params: SearchParams): ListingFilters {
  const list = (value: string | string[] | undefined) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
  const one = (name: string) => list(params[name])[0]?.trim() ?? "";
  const rupees = (name: string) => (/^\d{1,8}$/.test(one(name)) ? Number(one(name)) * 100 : null);
  const values: Record<string, string[]> = {};
  for (const [name, raw] of Object.entries(params)) {
    if (!GROUP_PARAM.test(name)) continue;
    const chosen = [...new Set(list(raw).flatMap((v) => v.split(",")).map(key).filter(Boolean))].slice(0, MAX_VALUES);
    if (chosen.length > 0) values[name] = chosen;
  }
  const sort = one("sort") as ListingSort;
  return {
    values,
    minPaise: rupees("min"),
    maxPaise: rupees("max"),
    inStock: one("stock") === "in",
    onSale: one("sale") === "1",
    sort: LISTING_SORTS.includes(sort) ? sort : null,
    page: /^[1-9]\d{0,4}$/.test(one("page")) ? Number(one("page")) : 1,
  };
}

/** The address of a list; the same choice always gives the same address. */
export function listingQuery(filters: Partial<ListingFilters>, extra: Record<string, string> = {}): string {
  const out = new URLSearchParams(extra);
  for (const group of Object.keys(filters.values ?? {}).sort()) {
    const chosen = filters.values![group];
    if (chosen.length > 0) out.set(group, [...chosen].sort().join(","));
  }
  if (filters.minPaise) out.set("min", String(filters.minPaise / 100));
  if (filters.maxPaise) out.set("max", String(filters.maxPaise / 100));
  if (filters.inStock) out.set("stock", "in");
  if (filters.onSale) out.set("sale", "1");
  if (filters.sort) out.set("sort", filters.sort);
  if (filters.page && filters.page > 1) out.set("page", String(filters.page));
  const text = out.toString().replaceAll("%2C", ",");
  return text ? `?${text}` : "";
}

export const isFiltered = (f: ListingFilters) =>
  Object.keys(f.values).length > 0 || f.minPaise !== null || f.maxPaise !== null || f.inStock || f.onSale;

type Unit = { options: Record<string, string>; price: number; mrp: number | null; available: boolean };
const unitsOf = (row: ListingRow): Unit[] =>
  row.variants.length > 0 ? row.variants : [{ options: {}, price: row.price, mrp: row.mrp, available: row.available }];

const isOption = (group: string) => group === "size" || group === "color" || group.startsWith("opt_");

function productMatches(row: ListingRow, f: ListingFilters, categoryKeys: Map<string, string>, skip?: string): boolean {
  return Object.entries(f.values).every(([group, chosen]) => {
    if (group === skip || isOption(group)) return true;
    const own = group === "brand" ? row.brand : group === "category" ? categoryKeys.get(row.categoryId ?? "") : row.fields[group.slice(3)];
    return own !== undefined && own !== null && chosen.includes(key(own));
  });
}

/** One and the same variant must have every chosen value, the price and the stock (§7.2). */
function unitMatches(unit: Unit, f: ListingFilters, skip?: string): boolean {
  if (skip !== "price" && ((f.minPaise !== null && unit.price < f.minPaise) || (f.maxPaise !== null && unit.price > f.maxPaise))) return false;
  if (skip !== "stock" && f.inStock && !unit.available) return false;
  if (skip !== "sale" && f.onSale && !(unit.mrp !== null && unit.mrp > unit.price)) return false;
  return Object.entries(f.values).every(([group, chosen]) => group === skip || !isOption(group) || chosen.includes(key(unit.options[group] ?? "")));
}

export type FacetValue = { value: string; label: string; count: number; chosen: boolean };
export type Facet = { group: string; label: string; values: FacetValue[] };
export type ListingResult = {
  total: number;
  /** All matching products in order. */
  ids: string[];
  facets: Facet[];
  price: { min: number; max: number } | null;
  inStockCount: number;
  onSaleCount: number;
};

export type ListingContext = {
  /** Names to show for groups that are not options of a variant. */
  labels?: Record<string, string>;
  categories?: Map<string, { slug: string; name: string }>;
  /** Order of the sizes in the store's own list. */
  sizeOrder?: string[];
  defaultSort: ListingSort;
};

const SIZES = ["xxxs", "xxs", "xs", "s", "m", "l", "xl", "xxl", "2xl", "xxxl", "3xl", "4xl", "5xl", "6xl", "free size", "one size", "half", "full", "small", "regular", "medium", "large"];

function compareSizes(order: string[]) {
  const own = new Map(order.map((v, i) => [key(v), i]));
  const rank = (v: string): [number, number] => {
    const k = key(v);
    if (own.has(k)) return [0, own.get(k)!];
    if (SIZES.includes(k)) return [1, SIZES.indexOf(k)];
    const number = parseFloat(k);
    return Number.isNaN(number) ? [3, 0] : [2, number];
  };
  return (a: string, b: string) => {
    const [x, y] = [rank(a), rank(b)];
    return x[0] - y[0] || x[1] - y[1] || a.localeCompare(b);
  };
}

/** `rows` arrive in the order of the collection (or of relevance for a search). */
export function applyListing(rows: ListingRow[], f: ListingFilters, context: ListingContext): ListingResult {
  const categoryKeys = new Map([...(context.categories ?? [])].map(([id, c]) => [id, c.slug]));
  const match = (row: ListingRow, skip?: string) => (productMatches(row, f, categoryKeys, skip) ? unitsOf(row).filter((u) => unitMatches(u, f, skip)) : []);

  // Products
  const hits = rows.flatMap((row, position) => {
    const units = match(row);
    if (units.length === 0) return [];
    return [{ row, position, price: Math.min(...units.map((u) => u.price)), available: unitsOf(row).some((u) => u.available) }];
  });
  const sort = f.sort ?? context.defaultSort;
  hits.sort((a, b) => {
    const by =
      sort === "price-asc" ? a.price - b.price
      : sort === "price-desc" ? b.price - a.price
      : sort === "newest" ? b.row.publishedAt - a.row.publishedAt
      : sort === "best-selling" ? b.row.salesCount - a.row.salesCount || b.row.publishedAt - a.row.publishedAt
      : sort === "featured" ? Number(b.available) - Number(a.available) || a.position - b.position
      : a.position - b.position;
    return by || a.row.id.localeCompare(b.row.id);
  });

  // Counts: what a shopper would get by choosing this value, with the other groups as they are (§7.3)
  const groups = new Map<string, Map<string, { label: string; ids: Set<string> }>>();
  const note = (group: string, label: string, id: string | null) => {
    if (!label.trim()) return;
    const values = groups.get(group) ?? new Map<string, { label: string; ids: Set<string> }>();
    groups.set(group, values);
    const entry = values.get(key(label)) ?? { label, ids: new Set<string>() };
    values.set(key(label), entry);
    if (id) entry.ids.add(id);
  };
  const labelOf = (row: ListingRow, group: string): string | undefined =>
    group === "brand" ? (row.brand ?? undefined) : group === "category" ? context.categories?.get(row.categoryId ?? "")?.name : row.fields[group.slice(3)];
  const productGroups = new Set<string>(["brand", "category"]);
  for (const row of rows) for (const field of Object.keys(row.fields)) productGroups.add(`cf_${field}`);
  const optionGroups = new Set(rows.flatMap((row) => row.variants.flatMap((v) => Object.keys(v.options))));

  for (const group of optionGroups) {
    for (const row of rows) {
      for (const unit of row.variants) if (unit.options[group]) note(group, unit.options[group], null);
      for (const unit of match(row, group)) if (unit.options[group]) note(group, unit.options[group], row.id);
    }
  }
  for (const group of productGroups) {
    for (const row of rows) {
      const label = labelOf(row, group);
      if (label) note(group, label, match(row, group).length > 0 ? row.id : null);
    }
  }

  const bySize = compareSizes(context.sizeOrder ?? []);
  const slugOf = new Map([...(context.categories ?? [])].map(([, c]) => [key(c.name), c.slug]));
  const facets = [...groups].map(([group, values]): Facet => ({
    group,
    label: context.labels?.[group] ?? { size: "Size", color: "Colour", brand: "Brand", category: "Category" }[group] ?? group.replace(/^(opt|cf)_/, "").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()),
    values: [...values]
      .map(([value, { label, ids }]): FacetValue => {
        const stored = group === "category" ? (slugOf.get(value) ?? value) : value;
        return { value: stored, label, count: ids.size, chosen: f.values[group]?.includes(stored) ?? false };
      })
      .sort((a, b) => (group === "size" ? bySize(a.label, b.label) : a.label.localeCompare(b.label, "en", { numeric: true }))),
  }));
  const ORDER = ["category", "size", "color"];
  const place = (g: string) => (ORDER.includes(g) ? ORDER.indexOf(g) : g === "brand" ? 99 : 50);
  facets.sort((a, b) => place(a.group) - place(b.group) || a.label.localeCompare(b.label));

  const prices = rows.flatMap((row) => unitsOf(row).map((u) => u.price));
  return {
    total: hits.length,
    ids: hits.map((h) => h.row.id),
    facets,
    price: prices.length > 0 ? { min: prices.reduce((a, b) => Math.min(a, b)), max: prices.reduce((a, b) => Math.max(a, b)) } : null,
    inStockCount: rows.filter((row) => match(row, "stock").some((u) => u.available)).length,
    onSaleCount: rows.filter((row) => match(row, "sale").some((u) => u.mrp !== null && u.mrp > u.price)).length,
  };
}
