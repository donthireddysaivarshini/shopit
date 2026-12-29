import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkDocument } from "@/templates/core/document";
import { fashionManifest } from "@/templates/fashion/manifest";

/** TC-02, FT-07, AC-TPL-02: no store, person, address or picture of anybody in template code. */
const FORBIDDEN = [
  /shruthi/i, /choice studio/i, /shopit\.app/i, /demo@/i, /shopify/i, /\bzara\b/i, /h&m/i, /myntra/i, /ajio/i, /uniqlo/i,
  /unsplash\.com/i, /pexels\.com/i, /picsum\.photos/i, /cloudinary/i, /(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/, /[\w.]+@[\w-]+\.(com|in)\b/i, /₹\s?\d/,
];

describe("Fashion template contains no store content", () => {
  it("has no brand name, phone number, email, picture address or price in any file", () => {
    const roots = ["src/templates", "src/components/storefront/templates/fashion"];
    const offenders = roots.flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: "utf8" })
        .filter((file) => /\.tsx?$/.test(file))
        .flatMap((file) => {
          const text = readFileSync(path.join(root, file), "utf8");
          return FORBIDDEN.filter((pattern) => pattern.test(text)).map((pattern) => `${file}: ${pattern}`);
        })
    );
    expect(offenders).toEqual([]);
  });

  it("ships a default design that passes its own check, also for publishing", () => {
    expect(checkDocument(fashionManifest, fashionManifest.preset(), { publishing: true }).problems).toEqual([]);
  });
});
