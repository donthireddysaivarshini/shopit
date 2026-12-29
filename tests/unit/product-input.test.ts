import { describe, expect, it } from "vitest";
import { readProductForm } from "@/lib/catalog/product-input";

const read = (entries: Record<string, unknown> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ name: "Kurta", description: "Soft", priceRupees: "999", ...entries })) {
    fd.set(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  return readProductForm(fd);
};
const size = (value: string, more = {}) => ({ optionValues: { Size: value }, priceRupees: 999, inventory: 1, ...more });

describe("product form", () => {
  it.each([
    ["a price that is not a number", { priceRupees: "abc" }, /price/i],
    ["an MRP below the price", { mrpRupees: "500" }, /MRP/],
    ["a wrong HSN code", { hsnCode: "62A" }, /HSN/],
    ["an unknown GST rate", { gstRatePercent: "17" }, /GST/],
    ["part of a piece as stock", { inventory: "1.5" }, /stock/i],
    ["a typed photo address", { images: "https://example.com/a.jpg" }, /uploaded/i],
    ["a name in a script that gives no address", { name: "कुर्ता" }, /web address/i],
    ["too many tags", { tags: Array.from({ length: 21 }, (_, i) => `t${i}`).join(",") }, /20 tags/],
    ["an unreadable list", { variantsJson: "{oops" }, /could not be read/],
    ["a variant with negative stock", { variantsJson: [size("M"), size("L", { inventory: -1 })] }, /Row 2 of the variants.*inventory/],
    ["a variant without a value", { variantsJson: [{ priceRupees: 5, inventory: 1 }] }, /Row 1.*option and a value/],
    ["a variant whose MRP is below its price", { variantsJson: [size("M", { mrpRupees: 10 })] }, /Row 1.*MRP/],
    ["the same variant twice", { variantsJson: [size("M"), size(" m ")] }, /listed twice/],
    ["a variant that lacks one of the options", { variantsJson: [size("M"), { optionValues: { Size: "L", Color: "Red" }, inventory: 1 }] }, /no value for "Color"/],
    ["four options", { variantsJson: [{ optionValues: { a: "1", b: "1", c: "1", d: "1" }, inventory: 1 }] }, /at most 3 options/],
    ["a swatch that is not a colour", { optionsJson: [{ name: "Color", values: [{ value: "Red", swatchHex: "red" }] }], variantsJson: [] }, /options/],
  ])("refuses %s and says why", (_label, entries, message) => {
    expect(read(entries).error).toMatch(message);
  });

  it("names variants after their values, in the order of the options", () => {
    const { input, error } = read({
      optionsJson: [
        { name: "Color", values: [{ value: "Maroon", swatchHex: "#7A1F3D" }] },
        { name: "Size", values: ["M", "L"] },
      ],
      variantsJson: [{ optionValues: { size: "m", color: "maroon" }, priceRupees: 1099, inventory: 2, isActive: false }],
    });
    expect(error).toBeNull();
    expect(input!.variants!.options[0].values).toEqual([{ value: "Maroon", swatchHex: "#7a1f3d" }]);
    expect(input!.variants!.rows[0]).toMatchObject({
      title: "Maroon / M", optionValues: { Color: "Maroon", Size: "M" }, priceInPaise: 109900, isActive: false,
    });
  });

  it("leaves alone what the form did not contain", () => {
    expect(read().input).toMatchObject({ status: null, variants: null, photos: null, faqs: null, collectionIds: null });
    expect(read({ trackInventory: "off" }).input!.fields.trackInventory).toBe(false);
  });
});
