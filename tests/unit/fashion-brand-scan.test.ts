import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findOpening } from "@/templates/core/opening";
import { checkDocument } from "@/templates/core/document";
import { MANIFESTS } from "@/templates/registry";

/** TC-02, FT-07, AC-TPL-02: no store, person, address or picture of anybody in template code. */
const FORBIDDEN = [
  /shruthi/i, /choice studio/i, /shopit\.app/i, /demo@/i, /shopify/i, /\bzara\b/i, /h&m/i, /myntra/i, /ajio/i, /uniqlo/i,
  /unsplash\.com/i, /pexels\.com/i, /picsum\.photos/i, /cloudinary/i, /(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/, /[\w.]+@[\w-]+\.(com|in)\b/i, /₹\s?\d/,
];

describe("Templates contain no store content", () => {
  it("has no brand name, phone number, email, picture address or price in any file", () => {
    const roots = ["src/templates", "src/components/storefront"];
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

  it.each(Object.values(MANIFESTS).map((m) => [m.key, m] as const))("%s ships a default design that passes its own check, also for publishing", (_key, manifest) => {
    expect(checkDocument(manifest, manifest.preset(), { publishing: true }).problems).toEqual([]);
    // The setup wizard and designs from before can always find the headline and the photo.
    const opening = findOpening(manifest, manifest.preset())!;
    for (const id of Object.values(opening.fields)) expect(opening.defs.some((d) => d.id === id), id).toBe(true);
    // Each template opens in its own way; none is another one in other colours.
    const first = (m: typeof manifest) => m.preset().templates.home.order.map((id) => m.preset().templates.home.sections[id].type).join();
    expect(Object.values(MANIFESTS).filter((m) => first(m) === first(manifest))).toHaveLength(1);
  });
});
