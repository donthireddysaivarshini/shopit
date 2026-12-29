import { describe, expect, it } from "vitest";
import { applyListing, isFiltered, listingQuery, optionGroup, parseListingParams, type ListingRow, type SearchParams } from "@/lib/catalog/listing";

const variant = (size: string, color: string, price: number, available = true) => ({ options: { size, color }, price, mrp: 2000, available });
const row = (id: string, more: Partial<ListingRow> = {}): ListingRow => ({
  id, price: 1000, mrp: null, brand: null, categoryId: null, publishedAt: 0, salesCount: 0, available: true, variants: [], fields: {}, ...more,
});
const rows = [
  row("kurta", { variants: [variant("M", "Red", 1000), variant("L", "Red", 1500, false), variant("M", "Blue", 1000)], brand: "Loom", publishedAt: 3, salesCount: 1 }),
  row("saree", { variants: [variant("L", "Blue", 3000), variant("XL", "Red", 3000)], brand: "Weave", publishedAt: 2, salesCount: 9, fields: { occasion: "Wedding" } }),
  row("scarf", { price: 500, mrp: 700, publishedAt: 1 }),
  row("gone", { price: 100, available: false, publishedAt: 9 }),
];
const run = (params: SearchParams, more = {}) => applyListing(rows, parseListingParams(params), { defaultSort: "featured", ...more });
const count = (result: ReturnType<typeof run>, group: string) => Object.fromEntries(result.facets.find((f) => f.group === group)?.values.map((v) => [v.label, v.count]) ?? []);

describe("product lists", () => {
  it("one variant must have the size and the colour", () => {
    expect(run({ size: "l", color: "blue" }).ids).toEqual(["saree"]);
    expect(run({ size: "L", color: "Red" }).ids).toEqual(["kurta"]);
    expect(run({ size: "L", color: "Red", stock: "in" }).ids).toEqual([]);
    expect(run({ size: ["M", "XL"] }).ids).toEqual(["kurta", "saree"]);
  });

  it("filters by the price of a matching variant, by stock, sale, brand and fields", () => {
    expect(run({ size: "L", max: "15" }).ids).toEqual(["kurta"]);
    expect(run({ size: "M", min: "12" }).ids).toEqual([]);
    expect(run({ stock: "in" }).ids).not.toContain("gone");
    expect(run({ sale: "1" }).ids).toEqual(["kurta", "scarf"]);
    expect(run({ brand: "loom,weave", cf_occasion: "wedding" }).ids).toEqual(["saree"]);
  });

  it("the number beside a value is what choosing it gives", () => {
    const base = { color: "red" };
    const result = run(base);
    expect(count(result, "size")).toEqual({ M: 1, L: 1, XL: 1 });
    expect(count(result, "color")).toEqual({ Blue: 2, Red: 2 });
    for (const [size, expected] of Object.entries(count(result, "size"))) expect(run({ ...base, size }).total).toBe(expected);
    expect(count(run({ size: "XL" }), "color")).toEqual({ Blue: 0, Red: 1 });
    expect(run({ size: "L" }).inStockCount).toBe(run({ size: "L", stock: "in" }).total);
  });

  it("puts sizes in the store's order, or the usual one", () => {
    const order = (sizeOrder?: string[]) => run({}, { sizeOrder }).facets.find((f) => f.group === "size")!.values.map((v) => v.label);
    expect(order()).toEqual(["M", "L", "XL"]);
    expect(order(["XL", "L", "M"])).toEqual(["XL", "L", "M"]);
  });

  it("sorts by price, date and sales; featured keeps the collection order with sold out last", () => {
    expect(run({}).ids).toEqual(["kurta", "saree", "scarf", "gone"]);
    expect(applyListing([rows[3], rows[0]], parseListingParams({}), { defaultSort: "featured" }).ids).toEqual(["kurta", "gone"]);
    expect(run({ sort: "price-asc" }).ids).toEqual(["gone", "scarf", "kurta", "saree"]);
    expect(run({ sort: "price-desc", size: "L" }).ids).toEqual(["saree", "kurta"]);
    expect(run({ sort: "newest" }).ids[0]).toBe("gone");
    expect(run({ sort: "best-selling" }).ids[0]).toBe("saree");
    expect(applyListing([row("b"), row("a"), row("c")], parseListingParams({ sort: "price-asc" }), { defaultSort: "featured" }).ids).toEqual(["a", "b", "c"]);
  });

  it("ignores nonsense in the address and writes one address for one choice", () => {
    const nonsense = parseListingParams({ page: "-1", min: "abc", max: "1e9", sort: "drop table", "__proto__": "x", evil: "1", size: ",,", stock: "maybe" });
    expect(nonsense).toEqual({ values: {}, minPaise: null, maxPaise: null, inStock: false, onSale: false, sort: null, page: 1 });
    expect(isFiltered(nonsense)).toBe(false);
    expect(parseListingParams({ size: Array.from({ length: 50 }, (_, i) => `s${i}`).join() }).values.size).toHaveLength(20);
    const one = listingQuery(parseListingParams({ size: "M,L", color: "red", min: "500", page: "2" }));
    expect(one).toBe("?color=red&size=l,m&min=500&page=2");
    expect(listingQuery(parseListingParams({ min: "500", size: ["l", "m"], page: "2", color: "RED" }))).toBe(one);
  });

  it("knows the common names of options", () => {
    expect(["Colour", " color ", "Size", "Fabric type", "रंग"].map(optionGroup)).toEqual(["color", "color", "size", "opt_fabric-type", "opt_"]);
  });
});
