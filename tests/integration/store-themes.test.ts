import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 4: TC-01, TC-04, TC-06, TC-07, TC-08, TC-10, TC-12, TC-13. */
const session = vi.hoisted(() => ({ id: "", email: "", name: "Owner", sessionVersion: 1 }));
const updateTag = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag, unstable_cache: (load: () => unknown) => load }));
vi.mock("next/font/local", async () => ({ default: (await import("../lib/fonts-mock")).default }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({}),
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => (session.id ? { user: session } : null)) }));

import { saveCustomiserDraftAction } from "@/lib/actions/storefront-content-actions";
import { discardThemeDraftAction, publishThemeAction, restoreThemeVersionAction, saveThemeDraftAction, saveThemeVersionAction } from "@/lib/actions/theme-actions";
import { findMediaUsage } from "@/lib/media";
import { resolvePlaces } from "@/lib/themes/resolve";
import { getThemeDocument, getThemeForEditing, themeTag } from "@/lib/themes/store-themes";
import { getTemplateComponents } from "@/lib/template-registry";
import type { ThemeDocument } from "@/templates/core/define";
import { fashionManifest } from "@/templates/fashion/manifest";
import type { ThemeGlobals } from "@/templates/shared/globals";
import { Sections } from "@/templates/shared/render";

describe("Phase 4: store designs", () => {
  let fx: TwoStoreFixture;
  let a: string;
  let b: string;

  const as = (who: "A" | "B") => (session.id = who === "A" ? fx.storeA.ownerId : fx.storeB.ownerId);
  const draft = (storeId: string) => getThemeForEditing(storeId, "fashion");
  const change = async (storeId: string, edit: (d: ThemeDocument) => void) => {
    const { document, revision } = await draft(storeId);
    edit(document);
    return saveThemeDraftAction(storeId, document, revision);
  };
  const html = async (storeId: string, role: "DRAFT" | "PUBLISHED" = "PUBLISHED") => {
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    const document = await getThemeDocument(storeId, "fashion", role);
    const { sections, globals } = await resolvePlaces(fashionManifest, document, ["home"], { store, subdomainParam: store.subdomain, preview: role === "DRAFT" });
    return renderToStaticMarkup(createElement("div", null, createElement(Sections, { sections: sections.home, globals: globals as unknown as ThemeGlobals, preview: role === "DRAFT", promises: [] })));
  };
  const addProduct = (storeId: string, name: string) =>
    prisma.product.create({ data: { storeId, name, slug: name.toLowerCase(), description: "d", priceInPaise: 129900, mrpInPaise: 199900, inventory: 3, publishedAt: new Date() } });

  beforeAll(async () => {
    fx = await createTwoStoreFixture("p4");
    [a, b] = [fx.storeA.id, fx.storeB.id];
    const fashion = await prisma.template.findUniqueOrThrow({ where: { key: "fashion" } });
    expect(fashion.kind).toBe("SECTIONED");
    await prisma.store.updateMany({ where: { id: { in: [a, b] } }, data: { templateId: fashion.id } });
  });
  beforeEach(() => {
    as("A");
    updateTag.mockClear();
  });
  afterAll(() => fx.cleanup());

  it("shoppers see a change only after publishing, and publishing empties the cache of this store", async () => {
    const saved = await change(a, (d) => (d.templates.home.sections["quote-1"].settings.quote = "Woven in Kutch"));
    expect(saved).toMatchObject({ ok: true });
    expect(await html(a)).not.toContain("Woven in Kutch");
    expect(await html(a, "DRAFT")).toContain("Woven in Kutch");
    expect((await draft(a)).hasChanges).toBe(true);
    expect(updateTag).not.toHaveBeenCalled();

    expect(await publishThemeAction(a)).toMatchObject({ ok: true });
    expect(updateTag).toHaveBeenCalledWith(themeTag(a));
    expect(await html(a)).toContain("Woven in Kutch");
    expect((await draft(a)).hasChanges).toBe(false);
  });

  it("two stores with the same template share nothing", async () => {
    await addProduct(a, "AlphaSaree");
    await addProduct(b, "BetaShirt");
    for (const [store, colour, words] of [[a, "#7a1f3d", "Alpha house"], [b, "#1f3d7a", "Beta works"]] as const) {
      as(store === a ? "A" : "B");
      await change(store, (d) => {
        d.settings.colors.primary = colour;
        d.templates.home.sections.hero.blocks!["slide-1"].settings.heading = words;
        d.templates.home.sections["new-arrivals"].settings.source = "newest";
      });
      expect(await publishThemeAction(store)).toMatchObject({ ok: true });
    }
    const [pageA, pageB] = [await html(a), await html(b)];
    expect(pageA).toContain("Alpha house");
    expect(pageA).toContain("AlphaSaree");
    expect(pageA).not.toMatch(/Beta/);
    expect(pageB).not.toMatch(/Alpha/);
    expect((await getThemeDocument(b, "fashion", "PUBLISHED")).settings.colors.primary).toBe("#1f3d7a");
  });

  it("ids of another store, deleted collections and hidden pages show nothing and never fail", async () => {
    const foreignPhoto = await prisma.mediaAsset.create({ data: { storeId: b, url: "https://b.example/secret.webp" } });
    const foreignProduct = await prisma.product.findFirstOrThrow({ where: { storeId: b } });
    const collection = await prisma.collection.create({ data: { storeId: a, name: "Gone soon", slug: "gone" } });
    const page = await prisma.page.create({ data: { storeId: a, title: "Hidden", slug: "hidden", contentMd: "x", isPublished: false } });
    await prisma.productCollection.create({ data: { collectionId: collection.id, productId: (await prisma.product.findFirstOrThrow({ where: { storeId: a } })).id } });
    await change(a, (d) => {
      const slide = d.templates.home.sections.hero.blocks!["slide-1"].settings;
      Object.assign(slide, { desktopImage: { mediaId: foreignPhoto.id, alt: "" }, buttonLabel: "Read more", buttonLink: { kind: "page", id: page.id } });
      Object.assign(d.templates.home.sections["new-arrivals"].settings, { source: "manual", products: [foreignProduct.id] });
      Object.assign(d.templates.home.sections["best-sellers"].settings, { heading: "From a collection", collection: collection.id });
    });
    await publishThemeAction(a);
    const before = await html(a);
    expect(before).toContain("From a collection");
    expect(before).not.toMatch(/secret|BetaShirt|Read more|New arrivals/);

    await prisma.collection.delete({ where: { id: collection.id } });
    expect(await html(a)).not.toContain("From a collection");
    expect(await html(a, "DRAFT")).toMatch(/“Products” has no content yet/);
  });

  it("text can never become code", async () => {
    const evil = `<script>alert(1)</script><img src=x onerror=alert(1)>`;
    await change(a, (d) => {
      const { home } = d.templates;
      home.sections["quote-1"].settings.quote = evil;
      home.sections.text = { type: "rich_text", settings: { heading: evil, text: `${evil}\n\n[click](javascript:alert(1)) **bold** [shop](https://example.com)` } };
      home.order.push("text");
    });
    const page = await html(a, "DRAFT");
    expect(page).not.toMatch(/<script|<img src=x|href="javascript/i);
    expect(page).toContain("&lt;script&gt;");
    expect(page).toContain("<strong>bold</strong>");
    expect(page).toContain('href="https://example.com"');
  });

  it("refuses a save based on an older state, and saves nothing of an invalid design", async () => {
    const { document, revision } = await draft(a);
    expect(await saveThemeDraftAction(a, document, revision)).toMatchObject({ ok: true, revision: revision + 1 });
    expect(await saveThemeDraftAction(a, document, revision)).toMatchObject({ ok: false, code: "CONFLICT", revision: revision + 1 });
    const parallel = await Promise.all([saveThemeDraftAction(a, document, revision + 1), saveThemeDraftAction(a, document, revision + 1)]);
    expect(parallel.filter((r) => r.ok)).toHaveLength(1);
    document.settings.colors.primary = "url(x)";
    const refused = await saveThemeDraftAction(a, document, revision + 2);
    expect(refused).toMatchObject({ ok: false, code: "VALIDATION_FAILED", problems: [{ place: "settings", settingId: "primary" }] });
    expect((await draft(a)).revision).toBe(revision + 2);
  });

  it("versions bring back exactly the earlier design, and discard returns to the published one", async () => {
    await change(a, (d) => (d.templates.home.sections["quote-3"].settings.quote = "First"));
    const first = (await draft(a)).document;
    const named = await saveThemeVersionAction(a, "Before the sale");
    expect(named).toMatchObject({ ok: true });
    await change(a, (d) => d.templates.home.order.reverse());
    if (!named.ok) return;
    expect(await restoreThemeVersionAction(a, named.versionId)).toMatchObject({ ok: true, document: first });
    expect((await draft(a)).document).toEqual(first);
    expect(await prisma.themeVersion.count({ where: { storeId: a, source: "PRE_RESTORE" } })).toBe(1);

    expect(await discardThemeDraftAction(a)).toMatchObject({ ok: true });
    expect((await draft(a)).hasChanges).toBe(false);
    as("B");
    expect(await restoreThemeVersionAction(b, named.versionId)).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("keeps the last 30 published designs", async () => {
    await prisma.themeVersion.createMany({
      data: Array.from({ length: 35 }, (_, i) => ({ storeId: b, templateKey: "fashion", schemaVersion: 1, document: {}, source: "PUBLISH", createdAt: new Date(2020, 0, i + 1) })),
    });
    as("B");
    await publishThemeAction(b);
    expect(await prisma.themeVersion.count({ where: { storeId: b, label: null } })).toBe(30);
  });

  it("only people who may change the design can use the actions", async () => {
    const staff = await prisma.user.create({ data: { email: `staff-${Date.now()}@test.local`, name: "S", passwordHash: "x" } });
    await prisma.storeMember.create({ data: { storeId: a, userId: staff.id, role: "CATALOG_STAFF" } });
    const { document, revision } = await draft(a);
    session.id = staff.id;
    for (const result of [await saveThemeDraftAction(a, document, revision), await publishThemeAction(a), await discardThemeDraftAction(a), await saveThemeVersionAction(a, "x"), await restoreThemeVersionAction(a, "x")]) {
      expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
    }
    as("B");
    await expect(publishThemeAction(a)).rejects.toThrow("NEXT_NOT_FOUND");
    await prisma.user.delete({ where: { id: staff.id } });
  });

  it("the old customiser changes the same design: a draft first, then live", async () => {
    const photo = await prisma.mediaAsset.create({ data: { storeId: a, url: "https://a.example/logo.webp" } });
    const save = (publishNow: string) => {
      const fd = new FormData();
      Object.entries({ primaryColor: "#0F766E", secondaryColor: "#111827", logoUrl: photo.url, heroHeadline: "Old form", heroSubtext: "Sub", announcementEnabled: "on", announcementText: "Free delivery above {free_shipping_threshold}", announcementLink: "/contact", publishNow }).forEach(([k, v]) => fd.set(k, v));
      return saveCustomiserDraftAction(a, { error: null, success: null }, fd);
    };
    await save("false");
    expect(await html(a)).not.toContain("Old form");
    await save("true");
    expect(await html(a)).toContain("Old form");
    const live = await getThemeDocument(a, "fashion", "PUBLISHED");
    expect(live.settings).toMatchObject({ colors: { primary: "#0f766e", primaryText: "#ffffff" }, brand: { logo: { mediaId: photo.id } } });
    const store = await prisma.store.findUniqueOrThrow({ where: { id: a } });
    const { sections } = await resolvePlaces(fashionManifest, live, ["header"], { store, subdomainParam: "x", preview: false });
    expect(sections.header[0].blocks[0].settings).toMatchObject({ text: "Free delivery above ₹999", link: { href: "/contact" } });
    expect((await findMediaUsage(a, photo)).map((u) => u.label)).toContain("Store design");
  });

  it("a fashion store from before this table keeps its colour and words", async () => {
    await prisma.storeTheme.deleteMany({ where: { storeId: b } });
    await prisma.store.update({ where: { id: b }, data: { theme: { primaryColor: "#123456", secondaryColor: "#111111", logoUrl: "", heroHeadline: "Since 1999", heroSubtext: "Hello" } } });
    const shown = await getThemeDocument(b, "fashion", "PUBLISHED");
    expect(await prisma.storeTheme.count({ where: { storeId: b } })).toBe(0);
    expect(shown.settings.colors.primary).toBe("#123456");
    expect(await html(b)).toContain("Since 1999");
    expect((await draft(b)).document).toEqual(shown);
    expect(await prisma.storeTheme.count({ where: { storeId: b } })).toBe(2);
  });

  it("every section renders with its defaults, and with everything filled in", async () => {
    const photo = await prisma.mediaAsset.create({ data: { storeId: a, url: "https://a.example/stores/s/media/m1/1080.webp", width: 1080, height: 1350 } });
    const { newSection } = await import("@/templates/core/document");
    const filled = (defs: readonly { id: string; type: string; default: unknown }[]) =>
      Object.fromEntries(
        defs.map((d) => [d.id, d.type === "text" || d.type === "textarea" || d.type === "richtext" ? `T-${d.id}` : d.type === "image" ? { mediaId: photo.id, alt: "Alt" } : d.type === "link" ? { kind: "home" } : d.type === "video" ? { kind: "youtube", videoId: "dQw4w9WgXcQ" } : d.default])
      );
    const store = await prisma.store.findUniqueOrThrow({ where: { id: a } });
    for (const def of Object.values(fashionManifest.sections).filter((d) => d.allowedIn.includes("home"))) {
      for (const full of [false, true]) {
        const section = newSection(def, full ? filled(def.settings) : {});
        if (full && def.settings.some((x: { id: string }) => x.id === "source")) section.settings.source = "newest";
        if (full) for (const block of Object.values(section.blocks ?? {})) block.settings = filled(def.blocks.find((x: { type: string }) => x.type === block.type).settings);
        const document = fashionManifest.preset();
        document.templates.home = { order: ["x"], sections: { x: section } };
        const { sections, globals } = await resolvePlaces(fashionManifest, document, ["home"], { store, subdomainParam: "x", preview: true });
        const out = renderToStaticMarkup(createElement("div", null, createElement(Sections, { sections: sections.home, globals: globals as unknown as ThemeGlobals, preview: true, promises: ["Secure online payment"] })));
        expect(out, def.type).not.toMatch(/undefined|\[object|NaN/);
        const words = Object.values(section.settings).filter((v): v is string => typeof v === "string" && v.startsWith("T-heading"));
        if (full && words.length > 0 && !sections.home[0].empty && def.type !== "recently_viewed") expect(out, def.type).toContain("T-heading");
      }
    }
  });

  it("the other five templates still have their own components", () => {
    const keys = ["minimal", "classic", "bold", "food", "electronics"];
    expect(new Set(keys.map((k) => getTemplateComponents(k).Home)).size).toBe(5);
  });
});
