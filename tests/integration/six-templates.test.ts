import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";

/** Every template opens as its own finished shop, and two merchants with the same one never meet. */
const session = vi.hoisted(() => ({ id: "", email: "", name: "O", sessionVersion: 1 }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: () => unknown) => load }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/font/local", async () => ({ default: (await import("../lib/fonts-mock")).default }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({}), redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { ThemeTextPage } from "@/components/storefront/theme-text-page";
import { upsertPageAction } from "@/lib/actions/page-actions";
import { toResolvedImage } from "@/lib/catalog/product-cards";
import { findMediaUsage } from "@/lib/media";
import { createStoreAction } from "@/lib/actions/store-actions";
import { saveThemeDraftAction } from "@/lib/actions/theme-actions";
import { starterKitFor } from "@/lib/starter/kits";
import { getStoreByParam } from "@/lib/store-resolution";
import { loadThemeFrame, loadThemePage } from "@/lib/themes/page";
import { getThemeDocument, getThemeForEditing, publishTheme, saveThemeDraft } from "@/lib/themes/store-themes";
import type { DesignKey } from "@/templates/core/define";
import { newSection } from "@/templates/core/document";
import { MANIFESTS } from "@/templates/registry";
import { Header } from "@/templates/shared/headers";
import { Footer } from "@/templates/shared/layout";
import { Sections } from "@/templates/shared/render";

const run = Date.now();
const KEYS = Object.keys(MANIFESTS) as DesignKey[];
const OPENING: Record<DesignKey, string> = { fashion: "hero_slider", classic: "offer_hero", minimal: "lead_image", bold: "campaign", food: "food_hero", electronics: "hero_slider" };
/** Only a demo may show invented guests and history. */
const EMPTY_AT_FIRST: Partial<Record<DesignKey, string[]>> = { fashion: ["editorial_quote", "brand_timeline", "testimonials"], food: ["testimonials"] };

describe("Six templates", () => {
  const stores: string[] = [];
  const users: string[] = [];
  const create = async (key: string, name: string) => {
    const user = await prisma.user.create({ data: { email: `six-${name}-${run}@test.local`, name } });
    users.push(user.id);
    Object.assign(session, { id: user.id, email: user.email });
    const template = await prisma.template.findUniqueOrThrow({ where: { key } });
    expect(template.kind).toBe("SECTIONED");
    const fd = new FormData();
    Object.entries({ name, subdomain: `six-${name}-${run}`, templateId: template.id, withSamples: "on" }).forEach(([k, v]) => fd.set(k, v));
    await expect(createStoreAction({ error: null }, fd)).rejects.toThrow("REDIRECT:");
    const store = await prisma.store.findUniqueOrThrow({ where: { subdomain: `six-${name}-${run}` } });
    stores.push(store.id);
    return store;
  };
  const open = async (subdomain: string) => {
    visitStore(subdomain);
    const store = (await getStoreByParam(subdomain))!;
    const [page, frame] = [await loadThemePage(store, subdomain, "home"), await loadThemeFrame(store, subdomain)];
    const html = renderToStaticMarkup(createElement("div", null,
      createElement(Header, { section: frame.sections.header.find((s) => s.type === "header") as never, globals: frame.globals, frame: frame.frame }),
      createElement(Sections, page as never),
      createElement(Footer, { section: frame.sections.footer[0] as never, globals: frame.globals, frame: frame.frame })));
    return { ...page, html, store };
  };

  beforeEach(() => cookieJar.clear());
  afterAll(async () => {
    for (const id of stores) {
      await prisma.subscription.deleteMany({ where: { storeId: id } });
      await prisma.store.delete({ where: { id } });
    }
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it.each(KEYS)("%s: two shops, each finished and each its own", async (key) => {
    const [a, b] = [await create(key, `${key}-a`), await create(key, `${key}-b`)];
    const first = await open(a.subdomain);
    expect(first.globals.design).toBe(key);
    const shown = first.sections.filter((s) => !s.empty);
    expect(shown[0].type).toBe(OPENING[key]);
    const expected = MANIFESTS[key].preset().templates.home;
    const missing = expected.order.map((id) => expected.sections[id].type).filter((type) => !shown.some((s) => s.type === type));
    expect(missing.filter((type) => !EMPTY_AT_FIRST[key]?.includes(type))).toEqual([]);
    expect(first.html).not.toMatch(/undefined|\[object|NaN/);
    const kit = starterKitFor(key);
    expect(await prisma.product.count({ where: { storeId: a.id } })).toBe(kit.products.length);
    for (const c of kit.categories) expect(first.html, c.name).toContain(c.name.replaceAll("&", "&amp;"));

    // Merchant A gives it another face and one more section; B stays as it was.
    const before = (await open(b.subdomain)).html;
    const { document, revision } = await getThemeForEditing(a.id, key);
    document.settings.colors.primary = "#0f3d3e";
    document.settings.typography.headingFont = "lora";
    document.templates.home.sections.extra = newSection(MANIFESTS[key].sections.rich_text, { heading: "Only here", text: "Our own words" });
    document.templates.home.order = ["extra", ...document.templates.home.order.toReversed()];
    const actor = { storeId: a.id, templateKey: key, userId: a.ownerId };
    await saveThemeDraft(actor, document, revision);
    expect((await open(a.subdomain)).html).not.toContain("Only here"); // a draft is nobody's business yet
    await publishTheme(actor);
    const after = await open(a.subdomain);
    expect(after.html).toContain("Only here");
    expect(after.globals.colors.primary).toBe("#0f3d3e");
    expect(after.sections.filter((s) => !s.empty)[0].id).toBe("extra");
    expect((await open(b.subdomain)).html).toBe(before);
    expect(JSON.stringify(await getThemeDocument(b.id, key, "PUBLISHED"))).not.toMatch(/Only here|0f3d3e/);

    // The owner of B asks for the design of A.
    Object.assign(session, { id: b.ownerId });
    const stolen = await saveThemeDraftAction(a.id, document as never, 1).catch((e: Error) => ({ error: e.message }));
    expect(JSON.stringify(stolen)).toMatch(/permission|access|not allowed|FORBIDDEN|NOT_FOUND/i);
    // Nothing is shared: products, choices, fields and photos have other ids.
    const ids = async (storeId: string) => [
      ...(await prisma.product.findMany({ where: { storeId }, select: { id: true } })), ...(await prisma.modifierGroup.findMany({ where: { storeId }, select: { id: true } })),
      ...(await prisma.customFieldDefinition.findMany({ where: { storeId }, select: { id: true } })), ...(await prisma.mediaAsset.findMany({ where: { storeId }, select: { id: true } })),
    ].map((r) => r.id);
    const [ofA, ofB] = [await ids(a.id), await ids(b.id)];
    expect(ofA.filter((id) => ofB.includes(id))).toEqual([]);
    expect(ofA.filter((id) => JSON.stringify(document).includes(id)).length).toBeGreaterThan(0);
  }, 60_000);

  it("a page can have a photo of this store, never one of another", async () => {
    const [mine, other] = [await create("fashion", "about-a"), await create("fashion", "about-b")];
    const [own, foreign] = await Promise.all([mine.id, other.id].map((storeId) => prisma.mediaAsset.findFirstOrThrow({ where: { storeId, kind: "IMAGE" } })));
    Object.assign(session, { id: mine.ownerId });
    const save = (imageMediaId: string) => {
      const fd = new FormData();
      Object.entries({ title: "Our story", contentMd: "We began small.", status: "PUBLISHED", imageMediaId, imagePlace: "SIDE" }).forEach(([k, v]) => fd.set(k, v));
      return upsertPageAction(mine.id, null, { error: null }, fd).then((r) => r.error, (e: Error) => e.message);
    };
    expect(await save(foreign.id)).toMatch(/no longer in your library/);
    expect(await save(own.id)).toMatch(/^REDIRECT:/);
    expect(await prisma.page.findFirstOrThrow({ where: { storeId: mine.id, title: "Our story" } })).toMatchObject({ imageMediaId: own.id, imagePlace: "SIDE" });
    visitStore(mine.subdomain);
    const store = (await getStoreByParam(mine.subdomain))!;
    const html = renderToStaticMarkup(await ThemeTextPage({ store, param: mine.subdomain, place: "page", title: "Our story", text: "We began small.", updatedAt: new Date(), path: "/pages/our-story", photo: { image: toResolvedImage(own), place: "SIDE" } }) as never);
    expect(html).toContain(own.url);
    // A photo on a page is in use, so it is not deleted by accident.
    expect((await findMediaUsage(mine.id, own)).map((u) => u.label)).toContain('Page "Our story"');
  }, 60_000);

  it("a shop from before keeps its colour, words and announcement in the new design", async () => {
    const old = await create("classic", "old");
    await prisma.storeTheme.deleteMany({ where: { storeId: old.id } });
    await prisma.store.update({ where: { id: old.id }, data: { theme: { primaryColor: "#7a2036", secondaryColor: "#292524", logoUrl: "", heroHeadline: "Since 1987", heroSubtext: "On the main road" }, announcementEnabled: true, announcementText: "Closed on Sunday" } });
    const { html, globals } = await open(old.subdomain);
    expect(globals.colors.primary).toBe("#7a2036");
    expect(html).toContain("Since 1987");
    expect(html).toContain("On the main road");
    const document = await getThemeDocument(old.id, "classic", "PUBLISHED");
    expect(JSON.stringify(document.groups.header)).toContain("Closed on Sunday");
  }, 60_000);

});
