import { describe, expect, it } from "vitest";
import { planVariantDiff, type IncomingVariantInput } from "@/lib/catalog/variant-diff";

function makeIncoming(overrides: Partial<IncomingVariantInput> & { title: string }): IncomingVariantInput {
  return {
    optionValues: { Size: overrides.title.replace("Size: ", "") },
    optionName: "Size",
    optionValue: overrides.title.replace("Size: ", ""),
    priceInPaise: 99900,
    mrpInPaise: 129900,
    priceAdjustmentInPaise: 0,
    inventory: 10,
    sku: null,
    sortOrder: 0,
    ...overrides,
  };
}

describe("Phase 3: Stable variant diffing", () => {
  it("updates matched variants in place, creates new ones, and soft-deactivates removed ones", () => {
    const existing = [
      { id: "var_s", title: "Size: S", sku: "SKU-S", isActive: true },
      { id: "var_m", title: "Size: M", sku: "SKU-M", isActive: true },
      { id: "var_old", title: "Size: XL", sku: "SKU-XL", isActive: true },
    ];
    const incoming = [
      makeIncoming({ title: "Size: S", sku: "SKU-S", inventory: 25 }),
      makeIncoming({ title: "Medium", sku: "SKU-M", inventory: 8 }), // matched by SKU!
      makeIncoming({ title: "Size: L", sku: "SKU-L", inventory: 12 }),
    ];

    const plan = planVariantDiff(existing, incoming);

    expect(plan.toUpdate.map((u) => u.id)).toEqual(["var_s", "var_m"]);
    expect(plan.toUpdate[0].data.inventory).toBe(25);
    expect(plan.toUpdate[1].data.title).toBe("Medium");
    expect(plan.toCreate).toHaveLength(1);
    expect(plan.toCreate[0].title).toBe("Size: L");
    expect(plan.toDeactivateIds).toEqual(["var_old"]);
  });

  it("reactivates a previously deactivated variant when re-added", () => {
    const existing = [{ id: "var_xs", title: "Size: XS", sku: "SKU-XS", isActive: false }];
    const plan = planVariantDiff(existing, [makeIncoming({ title: "Size: XS", sku: "SKU-XS", inventory: 5 })]);

    expect(plan.toUpdate).toHaveLength(1);
    expect(plan.toUpdate[0].id).toBe("var_xs");
    expect(plan.toUpdate[0].data.isActive).toBe(true);
    expect(plan.toCreate).toHaveLength(0);
    expect(plan.toDeactivateIds).toEqual([]);
  });

  it("keeps the ids when options are renamed, reordered or two variants swap their SKU", () => {
    const existing = [
      { id: "a", title: "S / Black", sku: "1", isActive: true, optionValues: { Size: "S", Color: "Black" } },
      { id: "b", title: "S / White", sku: "2", isActive: true, optionValues: { Size: "S", Color: "White" } },
    ];
    const plan = planVariantDiff(existing, [
      makeIncoming({ title: "White / S", sku: "1", optionValues: { color: "white", size: "S" } }),
      makeIncoming({ id: "a", title: "Black / S", sku: "2", optionValues: { Colour: "Black", Size: "S" } }),
    ]);
    expect(plan.toUpdate.map((u) => [u.id, u.data.title])).toEqual([["b", "White / S"], ["a", "Black / S"]]);
    expect(plan.toCreate).toEqual([]);
    expect(plan.toDeactivateIds).toEqual([]);
  });
});
