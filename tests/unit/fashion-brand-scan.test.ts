import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateThemeDocument } from "@/templates/core/registry";
import { FASHION_DEFAULT_THEME_DOCUMENT } from "@/templates/fashion/preset";

const FORBIDDEN_PATTERNS = [
  /shopit\.app/i,
  /demo@shopit/i,
  /shopify/i,
  /zara/i,
  /h&m/i,
  /myntra/i,
  /ajio/i,
  /uniqlo/i,
  /unsplash\.com/i,
  /pexels\.com/i,
];

describe("Phase 5: Fashion storefront preset & brand neutrality (Rule 9)", () => {
  it("validates the default Fashion theme document against the theme engine schema", () => {
    const result = validateThemeDocument(FASHION_DEFAULT_THEME_DOCUMENT);
    expect(result.ok).toBe(true);
    expect(FASHION_DEFAULT_THEME_DOCUMENT.tokens.accent).toBe("#F5C800");
    expect(FASHION_DEFAULT_THEME_DOCUMENT.tokens.radius).toBe("none");
  });

  it("contains zero hard-coded merchant or third-party brand strings in Fashion template files", () => {
    const files = [
      path.join(process.cwd(), "src/templates/fashion/preset.ts"),
      path.join(process.cwd(), "src/components/storefront/templates/fashion/Home.tsx"),
    ];

    for (const filePath of files) {
      const content = readFileSync(filePath, "utf8");
      for (const pattern of FORBIDDEN_PATTERNS) {
        expect(pattern.test(content), `${filePath} matched forbidden pattern ${pattern}`).toBe(false);
      }
    }
  });
});
