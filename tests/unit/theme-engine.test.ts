import { describe, expect, it } from "vitest";
import { getTemplateKind, validateThemeDocument } from "@/templates/core/registry";
import { resolveThemeSections } from "@/templates/core/resolver";
import { themeTokensToCssVars } from "@/templates/core/css-vars";
import type { StoreThemeDocument } from "@/templates/core/types";

const BASE_DOC: StoreThemeDocument = {
  schemaVersion: 1,
  templateKey: "fashion",
  tokens: {
    background: "#FFFFFF",
    foreground: "#111111",
    surface: "#F5F5F5",
    muted: "#666666",
    accent: "#F5C800",
    accentForeground: "#111111",
    border: "#E5E5E5",
    displayFont: "Jost",
    bodyFont: "DM Sans",
    editorialFont: "Playfair Display",
    radius: "none",
    containerMaxWidth: "standard",
  },
  sections: [
    {
      id: "hero-1",
      type: "hero-banner",
      enabled: true,
      settings: { headline: "Modern essentials." },
    },
    {
      id: "cats-1",
      type: "category-strip",
      enabled: true,
      settings: { heading: "Categories", categorySlugs: ["tops", "deleted-cat"] },
    },
    {
      id: "grid-disabled",
      type: "product-grid",
      enabled: false,
      settings: { heading: "Hidden", columns: "3" },
    },
    {
      id: "grid-1",
      type: "product-grid",
      enabled: true,
      settings: { heading: "Featured", columns: "2", productIds: ["p1", "missing-prod"] },
    },
  ],
};

describe("Phase 4: Theme engine core", () => {
  it("distinguishes SECTIONED fashion template from LEGACY templates", () => {
    expect(getTemplateKind("fashion")).toBe("SECTIONED");
    expect(getTemplateKind("minimal")).toBe("LEGACY");
    expect(getTemplateKind("classic")).toBe("LEGACY");
    expect(getTemplateKind("bold")).toBe("LEGACY");
    expect(getTemplateKind("food")).toBe("LEGACY");
    expect(getTemplateKind("electronics")).toBe("LEGACY");
  });

  it("validates valid theme documents and rejects unknown section types or bad colors", () => {
    expect(validateThemeDocument(BASE_DOC).ok).toBe(true);

    const invalid = validateThemeDocument({
      ...BASE_DOC,
      sections: [{ id: "bad", type: "script-injector", enabled: true, settings: {} }],
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.errors[0]).toMatch(/Unknown section type/i);
    }

    const badColor = validateThemeDocument({
      ...BASE_DOC,
      tokens: { ...BASE_DOC.tokens, accent: "javascript:alert(1)" },
    });
    expect(badColor.ok).toBe(false);
  });

  it("resolves enabled sections and tolerates deleted category/product references", () => {
    const resolved = resolveThemeSections(BASE_DOC, {
      availableCategorySlugs: new Set(["tops"]),
      availableProductIds: new Set(["p1"]),
    });

    expect(resolved.map((s) => s.id)).toEqual(["hero-1", "cats-1", "grid-1"]);
    expect(resolved[1].settings.categorySlugs).toEqual(["tops"]);
    expect(resolved[1].warnings).toHaveLength(1);
    expect(resolved[2].settings.productIds).toEqual(["p1"]);
    expect(resolved[2].warnings).toHaveLength(1);
  });

  it("emits safe CSS custom properties from theme tokens", () => {
    const vars = themeTokensToCssVars(BASE_DOC.tokens);
    expect(vars["--st-accent"]).toBe("#F5C800");
    expect(vars["--st-radius"]).toBe("0px");
    expect(vars["--st-font-display"]).toBe("Jost");
    expect(() =>
      themeTokensToCssVars({ ...BASE_DOC.tokens, background: "red; background:url(x)" })
    ).toThrow(/Invalid theme tokens/i);
  });
});
