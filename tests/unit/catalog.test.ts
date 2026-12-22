import { describe, expect, it } from "vitest";
import {
  buildSmartCollectionWhere,
  escapeCsvCell,
  generateVariantMatrixCombinations,
  isPrivateOrLoopbackHost,
  parseProductsCsv,
} from "@/lib/catalog";

describe("Catalog v2 Helpers: Variant Matrix, CSV Parser & Formula Neutralization (UT-07b)", () => {
  it("generates Cartesian combinations for up to 3 option axes and rejects > 100 combos", () => {
    const { combos, error } = generateVariantMatrixCombinations([
      { name: "Size", values: ["S", "M", "L"] },
      { name: "Color", values: ["Red", "Blue"] },
      { name: "Fit", values: ["Slim", "Regular"] },
    ]);
    expect(error).toBeNull();
    expect(combos).toHaveLength(12);
    expect(combos[0]).toEqual({
      title: "S / Red / Slim",
      optionValues: { Size: "S", Color: "Red", Fit: "Slim" },
    });

    const tooMany = generateVariantMatrixCombinations([
      { name: "A", values: Array.from({ length: 11 }, (_, i) => `A${i}`) },
      { name: "B", values: Array.from({ length: 10 }, (_, i) => `B${i}`) },
    ]);
    expect(tooMany.error).toMatch(/100 combinations/i);
  });

  it("neutralizes spreadsheet formula injection characters in CSV exports", () => {
    expect(escapeCsvCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(escapeCsvCell("+SUM(1,2)")).toBe('"\'+SUM(1,2)"');
    expect(escapeCsvCell("@evil")).toBe("'@evil");
    expect(escapeCsvCell('Cotton, "Organic"')).toBe('"Cotton, ""Organic"""');
  });

  it("parses valid CSV product rows and rejects invalid prices or SSRF image URLs", () => {
    const csv = [
      "name,description,priceRupees,mrpRupees,sku,hsnCode,gstRatePercent,inventory,categorySlug,imageUrl,status",
      'Assam CTC,"Strong Assam tea",250,300,TEA-1,0902,5,25,,https://picsum.photos/seed/tea/400/400,ACTIVE',
      'Bad SSRF,"Private IP",100,,,0901,18,5,,http://169.254.169.254/latest/meta-data,ACTIVE',
      'Bad Price,"Negative",-50,,,0901,18,5,,,ACTIVE',
    ].join("\n");

    const parsed = parseProductsCsv(csv);
    expect(parsed.validRows).toHaveLength(1);
    expect(parsed.validRows[0].priceInPaise).toBe(25000);
    expect(parsed.errors).toHaveLength(2);
    expect(isPrivateOrLoopbackHost("http://127.0.0.1/img.png")).toBe(true);
    expect(isPrivateOrLoopbackHost("https://cdn.shopit.app/x.webp")).toBe(false);
  });

  it("builds smart collection Prisma where clauses", () => {
    const where = buildSmartCollectionWhere("store_1", { maxPriceInPaise: 99900, inStockOnly: true });
    expect(where).toMatchObject({
      storeId: "store_1",
      deletedAt: null,
      status: "ACTIVE",
      inventory: { gt: 0 },
      priceInPaise: { lte: 99900 },
    });
  });
});
