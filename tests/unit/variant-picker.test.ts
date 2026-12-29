import { describe, expect, it } from "vitest";
import { choose, initialSelection, missingOption, photosFor, selectedVariant, valueState, type PickerOption, type PickerVariant } from "@/lib/catalog/variant-picker";

const v = (id: string, Color: string, Size: string, canBuy = true): PickerVariant => ({ id, options: { Color, Size }, canBuy, priceInPaise: 1, mrpInPaise: null, sku: null, max: 3, left: null });
const variants = [v("rs", "Red", "S"), v("rm", "Red", "M", false), v("bm", "Blue", "M"), v("bl", "Blue", "L"), v("gs", "Green", "S", false)];
const options: PickerOption[] = [
  { name: "Color", isColour: true, values: ["Green", "Red", "Blue"].map((value) => ({ value, hex: null })) },
  { name: "Size", isColour: false, values: ["S", "M", "L"].map((value) => ({ value, hex: null })) },
];

describe("choosing a variant (AC-PDP-01)", () => {
  it("starts with the first colour that can be bought and asks for the size", () => {
    expect(initialSelection(variants, options)).toEqual({ Color: "Red" });
    expect(missingOption(options, { Color: "Red" })).toBe("Size");
    expect(selectedVariant(variants, options, { Color: "Red" })).toBeNull();
  });

  it("follows the link, unless that variant is sold out; the only one left is chosen at once", () => {
    expect(initialSelection(variants, options, "bl")).toEqual({ Color: "Blue", Size: "L" });
    expect(initialSelection(variants, options, "rm")).toEqual({ Color: "Red" });
    expect(initialSelection([v("a", "Red", "S"), v("b", "Red", "M", false)], options)).toEqual({ Color: "Red", Size: "S" });
    expect(initialSelection([v("b", "Red", "M", false)], options)).toEqual({});
  });

  it("marks values that do not fit or are sold out", () => {
    const red = { Color: "Red" };
    expect(["S", "M", "L"].map((s) => valueState(variants, red, "Size", s))).toEqual(["ok", "conflict", "conflict"]);
    expect(valueState(variants, {}, "Color", "Green")).toBe("none");
  });

  it("keeps the size with a new colour when it can be bought, else clears only the size", () => {
    expect(choose(variants, options, { Color: "Red", Size: "S" }, "Color", "Blue")).toEqual({ Color: "Blue" });
    expect(choose(variants, options, { Color: "Blue", Size: "M" }, "Size", "L")).toEqual({ Color: "Blue", Size: "L" });
    expect(choose(variants, options, { Color: "Red" }, "Color", "Green")).toEqual({ Color: "Red" });
  });

  it("whatever is clicked in whatever order, the result can be bought", () => {
    let selection = initialSelection(variants, options);
    let seed = 3;
    for (let i = 0; i < 500; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const option = options[seed % 2];
      selection = choose(variants, options, selection, option.name, option.values[(seed >> 8) % option.values.length].value);
      const found = selectedVariant(variants, options, selection);
      if (!missingOption(options, selection)) expect(found?.canBuy).toBe(true);
    }
  });

  it("shows the photos of the colour, else the general ones, else all", () => {
    const photo = (id: string, value?: string) => ({ id, option: value ? { name: "Color", value } : null });
    const photos = [photo("all"), photo("r1", "Red"), photo("r2", "Red")];
    expect(photosFor(photos, { Color: "Red" }).map((p) => p.id)).toEqual(["r1", "r2"]);
    expect(photosFor(photos, { Color: "Blue" }).map((p) => p.id)).toEqual(["all"]);
    expect(photosFor(photos.slice(1), { Color: "Blue" })).toHaveLength(2);
    expect(photosFor(photos, {})).toHaveLength(3);
  });
});
