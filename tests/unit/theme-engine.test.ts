import { describe, expect, it } from "vitest";
import { contrastRatio, readableOn } from "@/templates/core/colors";
import { PAGE_TEMPLATES, type TemplateManifest, type ThemeDocument } from "@/templates/core/define";
import { checkDocument, defaultSettings, migrateDocument, newSection, readDocument } from "@/templates/core/document";
import { buildMenuTree } from "@/templates/core/menu-tree";
import { linkValueSchema, settingSchema, videoValueSchema } from "@/templates/core/settings";
import { globalStyle } from "@/templates/shared/css";
import { fashionManifest as manifest } from "@/templates/fashion/manifest";
import type { ThemeGlobals } from "@/templates/shared/globals";

const edit = (change: (d: ThemeDocument) => void) => {
  const document = manifest.preset();
  change(document);
  return document;
};
const problems = (change: (d: ThemeDocument) => void, options = {}) => checkDocument(manifest, edit(change), options).problems.map((p) => p.message).join("\n");

describe("theme documents", () => {
  it("the default design has every page and every required section", () => {
    expect(readDocument(manifest, manifest.preset())).toEqual(checkDocument(manifest, manifest.preset()).document);
    expect(Object.keys(manifest.preset().templates)).toEqual([...PAGE_TEMPLATES]);
    expect(manifest.preset().templates.home.order.slice(0, 4)).toEqual(["hero", "categories", "quote-1", "new-arrivals"]);
  });

  it.each<[string, (d: ThemeDocument) => void, RegExp]>([
    ["a colour that is CSS", (d) => (d.settings.colors.primary = "red;background:url(x)"), /Main colour/],
    ["a section that does not exist", (d) => (d.templates.home.sections.hero.type = "script"), /"script" cannot be used here/],
    ["a name from the object prototype", (d) => (d.templates.home.sections.hero.type = "constructor"), /cannot be used here/],
    ["a section on the wrong page", (d) => (d.templates.cart.sections.main = newSection(manifest.sections.hero_slider)), /cannot be used here[\s\S]*"Bag" is missing/],
    ["a removed required section", (d) => (d.groups.header.order = ["announcement"]), /"Header" is missing/],
    ["a hidden required section", (d) => (d.groups.footer.sections.footer.disabled = true), /cannot be hidden/],
    ["two hero sliders", (d) => { d.templates.home.sections.two = newSection(manifest.sections.hero_slider); d.templates.home.order.push("two"); }, /used 1 time /],
    ["an order that names a missing section", (d) => d.templates.home.order.push("ghost"), /order of the sections/],
    ["too long text", (d) => (d.templates.home.sections["quote-1"].settings.quote = "x".repeat(141)), /at most 140/],
    ["an option that does not exist", (d) => (d.templates.home.sections["new-arrivals"].settings.layout = "spiral"), /Layout/],
    ["a number out of range", (d) => (d.templates.home.sections["new-arrivals"].settings.limit = 500), /Number of products/],
    ["a dangerous link", (d) => (d.templates.home.sections.hero.blocks!["slide-1"].settings.buttonLink = { kind: "url", url: "javascript:alert(1)" }), /Button link/],
    ["seven slides", (d) => { const h = d.templates.home.sections.hero; for (let i = 2; i < 8; i++) { h.blocks![`s${i}`] = structuredClone(h.blocks!["slide-1"]); h.blockOrder!.push(`s${i}`); } }, /at most 6/],
    ["an older editor", (d) => (d.schemaVersion = 99), /Reload/],
    ["a huge document", (d) => (d.settings.junk = { x: "y".repeat(300_000) }), /too large/],
  ])("refuses %s", (_label, change, message) => {
    expect(problems(change)).toMatch(message);
  });

  it("drops settings nobody defined and removes control characters", () => {
    const { document } = checkDocument(manifest, edit((d) => {
      Object.assign(d.settings.colors, { evil: "x" });
      d.templates.home.sections["quote-1"].settings.quote = "Two\u0000\nlines ";
    }));
    expect(document!.settings.colors).not.toHaveProperty("evil");
    expect(document!.templates.home.sections["quote-1"].settings.quote).toBe("Two lines");
  });

  it("reads anything without failing", () => {
    const complete = readDocument(manifest, {});
    expect(checkDocument(manifest, complete).problems).toEqual([]);
    for (const junk of [null, 7, "x", [], { templates: 5, settings: [], groups: { header: { order: [1, null], sections: "no" } } }]) {
      expect(readDocument(manifest, junk)).toEqual(complete);
    }
    const repaired = readDocument(manifest, edit((d) => {
      d.settings.colors.primary = "nonsense";
      d.templates.home.sections.hero.type = "gone";
      d.templates.home.sections["best-sellers"].settings.limit = "many";
    }));
    expect(repaired.settings.colors.primary).toBe("#000000");
    expect(repaired.templates.home.order).not.toContain("hero");
    expect(repaired.templates.home.sections["best-sellers"].settings).toMatchObject({ limit: 4, heading: "Best sellers", layout: "grid" });
  });

  it("a document of an older version still renders after the template changed (TC-09)", () => {
    const next: TemplateManifest = {
      ...manifest,
      schemaVersion: 3,
      migrations: [
        { from: 1, up: (d) => ({ ...d, step: "one" }) },
        { from: 2, up: (d) => {
          const doc = d as unknown as ThemeDocument;
          for (const section of Object.values(doc.templates.home.sections)) if (section.type === "old_quote") section.type = "editorial_quote";
          return d;
        } },
      ],
    };
    const old = edit((d) => { d.templates.home.sections["quote-1"].type = "old_quote"; d.templates.home.sections["quote-1"].settings.quote = "Kept"; });
    const before = JSON.stringify(old);
    expect(readDocument(next, old).templates.home.sections["quote-1"]).toMatchObject({ type: "editorial_quote", settings: { quote: "Kept" } });
    expect(JSON.stringify(old)).toBe(before);
    expect(() => migrateDocument({ ...next, migrations: [] }, old)).toThrow(/no migration from version 1/);
  });

  it("every section has valid defaults and names what it needs", () => {
    for (const def of Object.values(manifest.sections)) {
      for (const setting of [...def.settings, ...def.blocks.flatMap((b: { settings: unknown[] }) => b.settings)]) {
        expect(settingSchema(setting).safeParse(setting.default).success, `${def.type}.${setting.id}`).toBe(true);
      }
      const ids = def.settings.map((x: { id: string }) => x.id);
      expect(new Set(ids).size, def.type).toBe(ids.length);
      expect(def.allowedIn.length, def.type).toBeGreaterThan(0);
    }
  });
});

describe("setting values", () => {
  it("accepts web, mail and phone links and nothing that runs code", () => {
    const url = (value: string) => linkValueSchema.safeParse({ kind: "url", url: value }).success;
    for (const ok of ["https://example.com/a?b=1", "http://example.com", "mailto:hi@example.com", "tel:+911234567890"]) expect(url(ok), ok).toBe(true);
    for (const bad of ["javascript:alert(1)", " JaVaScRiPt:alert(1)", "data:text/html,x", "vbscript:x", "//evil.com", "/inside", "https://user:pw@evil.com", "ftp://x.com", ""]) expect(url(bad), bad).toBe(false);
  });

  it("keeps only the id of a YouTube video", () => {
    const read = (videoId: string) => videoValueSchema.safeParse({ kind: "youtube", videoId }).data?.videoId;
    for (const form of ["dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5", "https://youtu.be/dQw4w9WgXcQ", "https://m.youtube.com/watch?a=1&v=dQw4w9WgXcQ", "youtube.com/shorts/dQw4w9WgXcQ"]) expect(read(form), form).toBe("dQw4w9WgXcQ");
    for (const bad of ["https://evil.com/dQw4w9WgXcQ", "https://evil.com/?u=youtube.com/watch?v=dQw4w9WgXcQ", '"><script>']) expect(read(bad), bad).toBeUndefined();
  });

  it("writes only checked values into the CSS", () => {
    const globals = Object.fromEntries(manifest.globals.map((g) => [g.id, defaultSettings(g.settings)])) as unknown as ThemeGlobals;
    const css = globalStyle(globals) as Record<string, string | number>;
    expect(css).toMatchObject({ "--c-primary": "#000000", "--c-accent": "#f5c800", "--r-corner": "0px", "--container": "1600px" });
    expect(Object.values(css).every((v) => v !== undefined && !/[;{}<>]/.test(String(v)))).toBe(true);
  });

  it("measures contrast like the accessibility rules", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
    expect([readableOn("#f5c800"), readableOn("#111827")]).toEqual(["#000000", "#ffffff"]);
  });

  it("builds menus of two levels and survives circles", () => {
    const item = (id: string, parentId: string | null, sortOrder = 0) => ({ id, parentId, label: id, url: "/", sortOrder });
    const tree = buildMenuTree([item("b", null, 2), item("a", null, 1), item("a1", "a"), item("a11", "a1"), item("x", "y"), item("y", "x")], 2);
    expect(tree.map((n) => [n.id, n.children.map((c) => [c.id, c.children.length])])).toEqual([["a", [["a1", 0]]], ["b", []]]);
  });
});
