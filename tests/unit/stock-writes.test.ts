import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** PO-STK-04: outside the inventory service nobody may change a stock number that already exists. */
describe("Stock is changed in one place", () => {
  it("no other file increments, decrements or sets inventory in an update", () => {
    const offenders: string[] = [];
    const visit = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "generated") visit(full);
        } else if (/\.tsx?$/.test(entry.name) && entry.name !== "inventory.ts") {
          const text = readFileSync(full, "utf8");
          if (/inventory:\s*\{\s*(increment|decrement|set)/.test(text)) offenders.push(full);
          for (const m of text.matchAll(/\.(product|productVariant)\.(update|updateMany|upsert)\(\{[\s\S]*?\n\s*\}\);/g)) {
            if (/\binventory(:|,)/.test(m[0])) offenders.push(`${full}: ${m[1]}.${m[2]}`);
          }
        }
      }
    };
    visit("src");
    expect(offenders).toEqual([]);
  });
});
