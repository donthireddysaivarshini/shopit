import { describe, expect, it } from "vitest";
import {
  escapeCsvCell,
  generateVariantMatrixCombinations,
} from "@/lib/catalog";
import { parseCsv, unescapeCsvCell } from "@/lib/catalog/csv";
import { fetchPublicFile, isPublicAddress } from "@/lib/public-fetch";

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

  it("reads quoted commas, quotes and line breaks, and knows the real line numbers", () => {
    const rows = parseCsv('\uFEFFname,note\r\n"Kurta, red","He said ""hi""\nand left"\r\n\r\nScarf,\n');
    expect(rows).toEqual([
      { line: 1, cells: ["name", "note"] },
      { line: 2, cells: ["Kurta, red", 'He said "hi"\nand left'] },
      { line: 5, cells: ["Scarf", ""] },
    ]);
    for (const text of ["=1+1", "-40%", "it's", "'quoted'"]) {
      expect(unescapeCsvCell(parseCsv(escapeCsvCell(text))[0].cells[0])).toBe(text);
    }
  });

  it("knows which addresses are on the public internet", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "172.20.0.1", "192.168.1.1", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:0a00:0001::", "localhost"]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it.each(["http://127.0.0.1:1/a", "http://localhost:1/a", "http://[::1]:1/a", "http://2130706433/a", "file:///etc/passwd", "http://user:pw@8.8.8.8/"])(
    "never connects to %s",
    async (url) => {
      await expect(fetchPublicFile(url, 1000)).rejects.toThrow(/not a public website/);
    }
  );
});
