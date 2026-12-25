import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Server Actions Export Guard (Part A T5)", () => {
  it("exports only Action-named functions from src/lib/actions/*.ts", () => {
    const dir = path.join(process.cwd(), "src/lib/actions");
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    const violations: string[] = [];

    for (const file of files) {
      const content = readFileSync(path.join(dir, file), "utf8");
      const matches = content.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z0-9_]+)/g);
      for (const m of matches) {
        if (!m[1].endsWith("Action")) {
          violations.push(`${file}:${m[1]}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
