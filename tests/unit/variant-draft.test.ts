import { describe, expect, it } from "vitest";
import { addValues, buildRows, changeRows, colourOf, fillSkus, renameOption, sortSizes, titleOf, type OptionDraft, type VariantRow } from "@/lib/catalog/variant-draft";

const option = (name: string, ...values: string[]): OptionDraft => ({ name, values, swatches: {} });
const titles = (rows: VariantRow[]) => rows.map(titleOf);

describe("Sizes and colours of the product form", () => {
  it("takes typed and pasted values once, and puts letter sizes in order", () => {
    expect(addValues(["S"], " s, M ,, Extra   large")).toEqual(["S", "M", "Extra large"]);
    expect(sortSizes(["XL", "S", "xxl", "M"])).toEqual(["S", "M", "XL", "xxl"]);
    expect(sortSizes(["32", "28"])).toEqual(["32", "28"]);
    expect(colourOf(" Maroon ")).toMatch(/^#/);
    expect(colourOf("Vana")).toBeUndefined();
  });

  it("makes all combinations without a price of their own", () => {
    const { rows } = buildRows([option("Size", "S", "M"), option("Colour", "Black", "White")], []);
    expect(titles(rows)).toEqual(["S / Black", "S / White", "M / Black", "M / White"]);
    expect(rows.every((r) => r.priceRupees === "" && r.isActive)).toBe(true);
    expect(buildRows([], []).rows).toEqual([]);
    expect(buildRows([option("A", ...Array.from({ length: 101 }, (_, i) => String(i)))], []).error).toBeTruthy();
  });

  it("keeps saved pieces when a value is added, the option renamed, or a second option comes in", () => {
    const saved = buildRows([option("Size", "S", "M")], []).rows.map((r, i) => ({ ...r, id: `v${i}`, inventory: "7", priceRupees: "900" }));
    const more = buildRows([option("Size", "S", "M", "L")], saved).rows;
    expect(more.map((r) => r.id)).toEqual(["v0", "v1", undefined]);
    const renamed = buildRows([option("Fit", "S", "M")], renameOption(saved, "Size", "Fit")).rows;
    expect(renamed.map((r) => [r.id, r.inventory])).toEqual([["v0", "7"], ["v1", "7"]]);
    const two = buildRows([option("Size", "S", "M"), option("Colour", "Black", "White")], saved).rows;
    expect(two.map((r) => [titleOf(r), r.id, r.inventory])).toEqual([["S / Black", "v0", "7"], ["S / White", undefined, "0"], ["M / Black", "v1", "7"], ["M / White", undefined, "0"]]);
  });

  it("changes all at once, only one colour, or takes one size off", () => {
    let { rows } = buildRows([option("Size", "S", "M"), option("Colour", "Black", "White")], []);
    rows[0] = { ...rows[0], id: "saved", inventory: "3" };
    rows = changeRows(rows, null, { price: "500", stock: "10" });
    expect(rows.map((r) => r.inventory)).toEqual(["3", "10", "10", "10"]);
    rows = changeRows(rows, { option: "Colour", value: "White" }, { price: "650" });
    expect(rows.map((r) => r.priceRupees)).toEqual(["500", "650", "500", "650"]);
    rows = changeRows(rows, { option: "Size", value: "M" }, { isActive: false });
    expect(rows.map((r) => r.isActive)).toEqual([true, true, false, false]);
    expect(changeRows(rows, null, {})).toEqual(rows);
  });

  it("fills only empty codes and never makes the same code twice", () => {
    const { rows } = buildRows([option("Colour", "Black", "Blackberry", "नीला")], []);
    rows[0].sku = "OWN-1";
    const skus = fillSkus([...rows, { ...rows[1], optionValues: { Colour: "Bla" } }], "Indigo Kurta").map((r) => r.sku);
    expect(skus[0]).toBe("OWN-1");
    expect(skus[1]).toBe("INDKUR-BLA");
    expect(new Set(skus).size).toBe(4);
  });
});
