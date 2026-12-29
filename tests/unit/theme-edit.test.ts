import { describe, expect, it } from "vitest";
import { checkDocument } from "@/templates/core/document";
import * as edit from "@/templates/core/edit";
import { fashionManifest as m } from "@/templates/fashion/manifest";

const doc = m.preset();
const valid = (d: typeof doc) => expect(checkDocument(m, d).problems).toEqual([]);

describe("changes of the design editor (TC-03)", () => {
  it("adds every section where it is allowed, up to its limit, and each result is valid", () => {
    for (const place of ["home", "collection", "product", "page", "header", "cart"] as const) {
      for (const def of edit.addableSections(m, doc, place)) {
        const added = edit.addSection(m, doc, place, def.type)!;
        valid(added.doc);
        expect(edit.removeSection(m, added.doc, place, added.id)).toEqual(doc);
      }
    }
    expect(edit.addSection(m, doc, "home", "hero_slider")).toBeNull(); // one per page
    expect(edit.addSection(m, doc, "home", "product_main")).toBeNull(); // belongs to another page
    expect(edit.addSection(m, doc, "home", "constructor")).toBeNull();
  });

  it("never removes or hides what a page needs", () => {
    expect(edit.removeSection(m, doc, "header", "header")).toBe(doc);
    expect(edit.toggleSection(m, doc, "product", "main").templates.product).toEqual(doc.templates.product);
    const hidden = edit.toggleSection(m, doc, "home", "hero");
    expect(hidden.templates.home.sections.hero.disabled).toBe(true);
    expect(edit.toggleSection(m, hidden, "home", "hero")).toEqual(doc);
  });

  it("moves sections and items, and ignores impossible moves", () => {
    const order = edit.moveSection(doc, "home", 0, 2).templates.home.order;
    expect(order.slice(0, 3)).toEqual(["categories", "quote-1", "hero"]);
    expect(edit.moveSection(doc, "home", 0, 99).templates.home.order).toEqual(doc.templates.home.order);
    let d = edit.addBlock(m, doc, "home", "hero", "slide")!.doc;
    expect(d.templates.home.sections.hero.blockOrder).toEqual(["slide-1", "slide-2"]);
    d = edit.moveBlock(d, "home", "hero", 1, 0);
    expect(d.templates.home.sections.hero.blockOrder).toEqual(["slide-2", "slide-1"]);
    d = edit.setSetting(d, "home", "hero", "slide-2", "heading", "New");
    valid(d);
    expect(edit.resetSection(m, edit.removeBlock(d, "home", "hero", "slide-1"), "home", "hero").templates.home.sections.hero.blockOrder).toEqual(["slide-1"]);
    for (let i = 0; i < 9; i++) d = edit.addBlock(m, d, "home", "hero", "slide")?.doc ?? d;
    expect(d.templates.home.sections.hero.blockOrder).toHaveLength(6);
  });

  it("undoes and repeats 50 steps, and typing in one field is one step", () => {
    let h = edit.startHistory(doc);
    for (let i = 0; i < 50; i++) h = edit.change(h, edit.setGlobal(h.present, "typography", "baseSize", 14 + (i % 5)), `step${i}`);
    const last = h.present;
    for (let i = 0; i < 50; i++) h = edit.undo(h);
    expect(h.present).toBe(doc);
    expect(edit.undo(h)).toBe(h);
    for (let i = 0; i < 50; i++) h = edit.redo(h);
    expect(h.present).toBe(last);
    for (const text of ["I", "In", "Ind"]) h = edit.change(h, edit.setSetting(h.present, "home", "quote-1", null, "quote", text), "quote-1.quote");
    expect(edit.undo(h).present).toBe(last);
    expect(edit.change(h, h.present)).toBe(h);
  });
});
