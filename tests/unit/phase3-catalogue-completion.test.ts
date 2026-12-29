import { describe, expect, it } from "vitest";
import { evaluateSmartCollectionRules } from "@/lib/catalog/smart-collections";
import { canDeleteMediaAsset } from "@/lib/catalog/media-guards";

describe("Phase 3: Smart collections, media safe-delete", () => {
  it("evaluates smart collection rules and enforces store isolation", () => {
    const prod = {
      storeId: "store_a",
      categoryId: "cat_sarees",
      priceInPaise: 250000,
      inventory: 4,
      tags: ["Silk", "Festive"],
      isActive: true,
      deletedAt: null,
    };

    expect(
      evaluateSmartCollectionRules({
        collectionStoreId: "store_a",
        product: prod,
        rules: { categoryId: "cat_sarees", tag: "silk", minPriceInPaise: 100000, maxPriceInPaise: 300000, inStockOnly: true },
      })
    ).toBe(true);

    expect(
      evaluateSmartCollectionRules({
        collectionStoreId: "store_b",
        product: prod,
        rules: {},
      })
    ).toBe(false);

    expect(
      evaluateSmartCollectionRules({
        collectionStoreId: "store_a",
        product: { ...prod, inventory: 0 },
        rules: { inStockOnly: true },
      })
    ).toBe(false);
  });

  it("blocks cross-tenant and referenced media deletion unless forced", () => {
    expect(canDeleteMediaAsset({ storeId: "s1", assetStoreId: "s2", activeProductReferences: 0 }).allowed).toBe(false);
    expect(canDeleteMediaAsset({ storeId: "s1", assetStoreId: "s1", activeProductReferences: 2 }).allowed).toBe(false);
    expect(canDeleteMediaAsset({ storeId: "s1", assetStoreId: "s1", activeProductReferences: 2, force: true }).allowed).toBe(true);
    expect(canDeleteMediaAsset({ storeId: "s1", assetStoreId: "s1", activeProductReferences: 0 }).allowed).toBe(true);
  });
});
