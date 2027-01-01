import { describe, expect, it } from "vitest";
import { parseHex, parseRgb, toRgb } from "@/lib/catalog/colour";
import { addValues, buildRows, changeRows, choicesInFileName, colourOf, fillSkus, renameOption, renameRowValue, renameValue, sortSizes, titleOf, type OptionDraft, type VariantRow } from "@/lib/catalog/variant-draft";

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

describe("Colours and names", () => {
  it("reads HEX and RGB as people write them, and nothing else", () => {
    expect(["#722F37", "722f37", " #abc "].map(parseHex)).toEqual(["#722f37", "#722f37", "#aabbcc"]);
    expect(["#12", "red", "#12345g", ""].map(parseHex)).toEqual([null, null, null, null]);
    expect(["114, 47, 55", "114 47 55", "rgb(114,47,55)"].map(parseRgb)).toEqual(["#722f37", "#722f37", "#722f37"]);
    expect(["256, 0, 0", "1, 2", "1,2,3,4", "-1,0,0", "a,b,c", ""].map(parseRgb)).toEqual([null, null, null, null, null, null]);
    expect(toRgb("#ff8c42")).toBe("255, 140, 66");
    expect(parseRgb(toRgb("#0a0b0c"))).toBe("#0a0b0c");
  });

  it("gives a value another name with its colour, its id, its price and its stock", () => {
    const option: OptionDraft = { name: "Colour", values: ["Red", "Blue"], swatches: { red: "#ff0000" }, valueIds: { red: "v1", blue: "v2" } };
    expect(renameValue(option, "Red", "  Wine  Red ")).toEqual({ name: "Colour", values: ["Wine Red", "Blue"], swatches: { "wine red": "#ff0000" }, valueIds: { "wine red": "v1", blue: "v2" } });
    expect(renameValue(option, "Red", "RED")!.values).toEqual(["RED", "Blue"]);
    expect([renameValue(option, "Red", "blue"), renameValue(option, "Red", " "), renameValue(option, "Red", "a, b")]).toEqual([null, null, null]);
    const { rows } = buildRows([option], []);
    expect(renameRowValue(rows, "Colour", "Red", "Wine Red").map(titleOf)).toEqual(["Wine Red", "Blue"]);
  });

  it("finds the choices in a file name, the longest name first and never a size", () => {
    const options = [{ name: "Clothing type", values: ["Feeding", "Non-Feeding"] }, { name: "Colour", values: ["Red", "Navy Blue", "Blue"] }, { name: "Size", values: ["S", "M"] }];
    expect(choicesInFileName("Red front.jpg", options)).toEqual({ Colour: "Red" });
    expect(choicesInFileName("non_feeding-navy-blue_M_02.PNG", options)).toEqual({ "Clothing type": "Non-Feeding", Colour: "Navy Blue" });
    expect(choicesInFileName("shredded.jpg", options)).toEqual({});
  });
});
