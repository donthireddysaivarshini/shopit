import { Children, isValidElement, type ReactNode } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 5: AC-PLP-01, AC-PLP-02, AC-PDP-01, AC-PDP-03, AC-SEARCH-01, AC-SEO-02, AC-SEO-04, SF-HOME-08. */
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: () => unknown) => load }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/font/local", async () => ({ default: (await import("../lib/fonts-mock")).default }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/", useRouter: () => ({}),
  redirect: vi.fn((url: string) => { throw new Error(`REDIRECT:${url}`); }),
  permanentRedirect: vi.fn((url: string) => { throw new Error(`PERMANENT:${url}`); }),
  notFound: vi.fn(() => { throw new Error("NOT_FOUND"); }),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => null) }));

import { GET as sitemap } from "@/app/api/storefront/[subdomain]/sitemap.xml/route";
import { GET as suggestRoute } from "@/app/api/storefront/[subdomain]/search/suggest/route";
import CategoryPage from "@/app/storefront/[subdomain]/category/[slug]/page";
import CollectionPage from "@/app/storefront/[subdomain]/collections/[slug]/page";
import ProductPage from "@/app/storefront/[subdomain]/products/[slug]/page";
import { getRecentlyViewedAction } from "@/lib/actions/shop-actions";
import { parseListingParams, type SearchParams } from "@/lib/catalog/listing";
import { getListing, loadListingRows, type ListingBase } from "@/lib/catalog/listing-data";
import { loadProductPage, loadRelated } from "@/lib/catalog/product-page";
import { decideRoute } from "@/lib/routing";
import { storeMetadata } from "@/lib/storefront-seo";
import { getThemeForEditing, publishTheme, saveThemeDraft } from "@/lib/themes/store-themes";

describe("Phase 5: fashion shop pages", () => {
  let fx: TwoStoreFixture;
  let a: string;
  let sub: string;
  const id: Record<string, string> = {};

  const make = async (name: string, data: Record<string, unknown> = {}, storeId = a) => {
    const p = await prisma.product.create({ data: { storeId, name, slug: name.toLowerCase().replace(/\s+/g, "-"), description: "d", priceInPaise: 100000, inventory: 5, publishedAt: new Date(), ...data } });
    return (id[name] = p.id);
  };
  const variant = (Size: string, Color: string, price: number, inventory: number, more = {}) => ({ title: `${Size} / ${Color}`, optionValues: { Size, Color }, optionName: "Variant", optionValue: `${Size} / ${Color}`, priceInPaise: price, inventory, ...more });
  const list = (base: ListingBase, params: SearchParams = {}, pageSize = 24) => getListing({ storeId: a, subdomainParam: sub, base, filters: parseListingParams(params), pageSize, defaultSort: base.kind === "search" ? "relevance" : "featured" });
  const names = async (...args: Parameters<typeof list>) => (await list(...args)).products.map((p) => p.name);
  const open = (page: unknown, slug: string, query = {}) => (page as (p: object) => Promise<unknown>)({ params: Promise.resolve({ subdomain: sub, slug }), searchParams: Promise.resolve(query) });

  beforeAll(async () => {
    fx = await createTwoStoreFixture("p5");
    a = fx.storeA.id;
    sub = fx.storeA.subdomain;
    const fashion = await prisma.template.findUniqueOrThrow({ where: { key: "fashion" } });
    await prisma.store.updateMany({ where: { id: { in: [a, fx.storeB.id] } }, data: { templateId: fashion.id } });
    const women = await prisma.category.create({ data: { storeId: a, name: "Women", slug: "women" } });
    const kurtas = await prisma.category.create({ data: { storeId: a, name: "Kurtas", slug: "kurtas", parentId: women.id } });
    id.women = women.id;
    id.kurtas = kurtas.id;
    await make("Indigo Kurta", {
      categoryId: kurtas.id, sku: "IND-1", tags: ["festive"], inventory: 0,
      variants: { create: [variant("M", "Blue", 120000, 3), variant("L", "Blue", 150000, 0), variant("M", "Red", 120000, 8), variant("S", "Red", 90000, 9, { isActive: false })] },
      options: { create: [{ name: "Color", position: 0, values: { create: [{ value: "Blue", position: 0, swatchHex: "#1f3d7a" }, { value: "Red", position: 1, swatchHex: "#aa0000" }] } }, { name: "Size", position: 1, values: { create: [{ value: "S" }, { value: "M" }, { value: "L" }] } }] },
    });
    await make("Banarasi Saree", { categoryId: women.id, brand: "Loomworks", priceInPaise: 500000, mrpInPaise: 700000, inventory: 1 });
    await make("Cotton Scarf", { priceInPaise: 40000, inventory: 0 });
    await make("Hidden Draft", { status: "DRAFT", isActive: false });
    await make("Foreign Kurta", {}, fx.storeB.id);
  });
  afterAll(async () => {
    await prisma.stockReservation.deleteMany({ where: { storeId: a } });
    await fx.cleanup();
  });

  it("lists only visible products of this store, with right filters and counts", async () => {
    const all = await list({ kind: "all" });
    expect(all.products.map((p) => p.name).sort()).toEqual(["Banarasi Saree", "Cotton Scarf", "Indigo Kurta"]);
    expect(all.ids.at(-1)).toBe(id["Cotton Scarf"]); // sold out comes last
    expect(all.facets.find((f) => f.group === "size")!.values.map((v) => [v.label, v.count])).toEqual([["M", 1], ["L", 1]]);
    expect(all.swatches).toMatchObject({ blue: "#1f3d7a" });
    expect(await names({ kind: "all" }, { size: "L", color: "blue" })).toEqual(["Indigo Kurta"]);
    expect(await names({ kind: "all" }, { size: "L", color: "blue", stock: "in" })).toEqual([]);
    expect(await names({ kind: "all" }, { size: "S" })).toEqual([]); // only a variant that was taken off sale
    expect(await names({ kind: "all" }, { max: "1300", min: "1100" })).toEqual(["Indigo Kurta"]);
    expect((await list({ kind: "category", ids: [id.women, id.kurtas] })).total).toBe(2);
  });

  it("counts pieces that somebody is paying for as gone", async () => {
    const row = async () => (await loadListingRows(a, { kind: "all" })).find((r) => r.id === id["Banarasi Saree"])!;
    expect((await row()).available).toBe(true);
    const hold = await prisma.stockReservation.create({ data: { storeId: a, orderId: "o", productId: id["Banarasi Saree"], quantity: 1, expiresAt: new Date(Date.now() + 60_000) } });
    expect((await row()).available).toBe(false);
    expect((await loadProductPage(a, "banarasi-saree", 5))!.purchase.single).toMatchObject({ canBuy: false, left: null });
    await prisma.stockReservation.update({ where: { id: hold.id }, data: { expiresAt: new Date(0) } });
    expect((await row()).available).toBe(true);
  });

  it.each([
    ["part of a name", "indigo", ["Indigo Kurta"]],
    ["a spelling mistake", "banarsi sari", ["Banarasi Saree"]],
    ["another mistake", "kurtha", ["Indigo Kurta"]],
    ["an SKU", "ind-1", ["Indigo Kurta"]],
    ["a tag", "Festive", ["Indigo Kurta"]],
    ["a brand", "loomworks", ["Banarasi Saree"]],
    ["a category", "kurtas", ["Indigo Kurta"]],
    ["signs with a meaning in SQL", "%", []],
    ["an attack", "'; DROP TABLE \"Product\"; --", []],
    ["something else", "refrigerator", []],
  ])("search finds by %s", async (_label, text, expected) => {
    expect(await names({ kind: "search", text })).toEqual(expected);
  });

  it("suggests products and groups on the shop's own address", async () => {
    visitStore(sub);
    expect(decideRoute({ host: `${sub}.localhost:3000`, pathname: "/api/search/suggest", signedIn: false })).toMatchObject({ kind: "rewrite", path: `/api/storefront/${sub}/search/suggest` });
    expect(decideRoute({ host: `${sub}.localhost:3000`, pathname: "/api/pincode", signedIn: false })).toMatchObject({ kind: "rewrite", path: `/api/storefront/${sub}/pincode` });
    const ask = async (q: string) => (await suggestRoute(new Request(`http://x/api?q=${encodeURIComponent(q)}`), { params: Promise.resolve({ subdomain: sub }) })).json();
    expect(await ask("kurta")).toEqual({ products: [expect.objectContaining({ name: "Indigo Kurta", href: "/products/indigo-kurta", priceInPaise: 120000 })], groups: [{ name: "Kurtas", href: "/category/kurtas" }] });
    expect(await ask("k")).toEqual({ products: [], groups: [] });
  });

  it("the product page knows what can be bought and tells no exact stock above the limit", async () => {
    const data = (await loadProductPage(a, "indigo-kurta", 5))!;
    expect(data.purchase.options.map((o) => [o.name, o.isColour, o.values.map((v) => v.value)])).toEqual([["Color", true, ["Blue", "Red"]], ["Size", false, ["M", "L"]]]);
    const byTitle = Object.fromEntries(data.purchase.variants.map((v) => [`${v.options.Size} ${v.options.Color}`, v]));
    expect(byTitle["M Blue"]).toMatchObject({ canBuy: true, left: 3, max: 3 });
    expect(byTitle["L Blue"]).toMatchObject({ canBuy: false, left: null });
    expect(byTitle["M Red"]).toMatchObject({ canBuy: true, left: null, max: 8 });
    expect(await loadProductPage(a, "hidden-draft", 5)).toBeNull();
    expect(await loadProductPage(a, "foreign-kurta", 5)).toBeNull();
    expect((await loadRelated(a, sub, { id: id["Indigo Kurta"], category: { id: id.kurtas, parentId: id.women } }, 4)).map((p) => p.name)).toEqual(["Banarasi Saree"]);
  });

  it("draws the product page with safe structured data", async () => {
    await prisma.product.update({ where: { id: id["Banarasi Saree"] }, data: { description: "Fine </script><script>alert(1)</script>" } });
    visitStore(sub);
    cookieJar.clear();
    const shell = (await open(ProductPage, "banarasi-saree")) as { type: (p: object) => Promise<ReactNode>; props: object };
    const page = await shell.type(shell.props);
    const scripts: string[] = [];
    const walk = (node: ReactNode) =>
      Children.forEach(node, (child) => {
        if (!isValidElement<{ children?: ReactNode; dangerouslySetInnerHTML?: { __html: string } }>(child)) return;
        if (child.props.dangerouslySetInnerHTML) scripts.push(child.props.dangerouslySetInnerHTML.__html);
        walk(child.props.children);
      });
    walk(page);
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).not.toContain("</script>");
    expect(JSON.parse(scripts[0])).toMatchObject({ "@type": "Product", brand: { name: "Loomworks" }, offers: { price: "5000.00", priceCurrency: "INR", availability: "https://schema.org/InStock" } });
  });

  it("describes the shop with the words and pictures of its own design", async () => {
    const photo = await prisma.mediaAsset.create({ data: { storeId: a, url: "https://a.example/stores/s/media/m/1080.webp" } });
    const { document, revision } = await getThemeForEditing(a, "fashion");
    Object.assign(document.templates.home.sections.hero.blocks!["slide-1"].settings, { heading: "Woven in Kutch", subheading: "Since 1970", desktopImage: { mediaId: photo.id, alt: "" } });
    document.settings.brand.favicon = { mediaId: photo.id, alt: "" };
    const actor = { storeId: a, templateKey: "fashion", userId: fx.storeA.ownerId };
    await saveThemeDraft(actor, document, revision);
    await publishTheme(actor);
    expect(await storeMetadata(sub)).toMatchObject({
      description: "Woven in Kutch. Since 1970", openGraph: { images: [photo.url] }, icons: { icon: "https://a.example/stores/s/media/m/320.webp" },
    });
  });

  it("old addresses move for good, unknown and hidden ones are not found", async () => {
    await prisma.slugRedirect.createMany({ data: [["PRODUCT", "old-kurta", "indigo-kurta"], ["CATEGORY", "ladies", "women"], ["COLLECTION", "old-new", "new-arrivals"]].map(([entityType, oldSlug, newSlug]) => ({ storeId: a, entityType, oldSlug, newSlug })) });
    const settle = async (page: unknown, slug: string) => {
      let node = (await open(page, slug).catch((e: Error) => e.message)) as string | { type: (p: object) => Promise<unknown>; props: object };
      if (typeof node !== "string") node = (await node.type(node.props).then(() => "OK", (e: Error) => e.message)) as string;
      return node;
    };
    expect(await settle(ProductPage, "old-kurta")).toBe("PERMANENT:/products/indigo-kurta");
    expect(await settle(CategoryPage, "ladies")).toBe("PERMANENT:/category/women");
    expect(await settle(CollectionPage, "old-new")).toBe("PERMANENT:/collections/new-arrivals");
    expect(await settle(ProductPage, "hidden-draft")).toBe("NOT_FOUND");
    expect(await settle(CategoryPage, "nothing")).toBe("NOT_FOUND");
    expect(await settle(CategoryPage, "women")).toBe("OK");
    await prisma.category.update({ where: { id: id.women }, data: { isVisible: false } });
    expect(await settle(CategoryPage, "kurtas")).toBe("NOT_FOUND");
    await prisma.category.update({ where: { id: id.women }, data: { isVisible: true } });
  });

  it("the sitemap names lists with visible products only", async () => {
    await prisma.category.create({ data: { storeId: a, name: "Empty", slug: "empty" } });
    const xml = await (await sitemap(new Request("http://x"), { params: Promise.resolve({ subdomain: sub }) })).text();
    for (const path of ["/products<", "/category/women<", "/category/kurtas<", "/products/indigo-kurta<"]) expect(xml).toContain(path);
    for (const path of ["/category/empty", "hidden-draft", "foreign"]) expect(xml).not.toContain(path);
  });

  it("recently viewed keeps the order and drops what this store does not sell", async () => {
    visitStore(sub);
    const found = await getRecentlyViewedAction(sub, [id["Cotton Scarf"], id["Foreign Kurta"], id["Hidden Draft"], id["Indigo Kurta"]]);
    expect(found.map((p) => p.name)).toEqual(["Cotton Scarf", "Indigo Kurta"]);
    expect(await getRecentlyViewedAction(sub, Array.from({ length: 9 }, () => "x"))).toEqual([]);
  });

  it("answers in time for 5,000 products with 30,000 variants", async () => {
    const storeId = fx.storeB.id;
    await prisma.$executeRaw`INSERT INTO "Product" (id, "storeId", name, slug, description, "priceInPaise", inventory, "publishedAt", "updatedAt") SELECT 'speed' || n, ${storeId}, 'Speed product ' || n, 'speed-' || n, 'd', 10000 + n, 5, NOW(), NOW() FROM generate_series(1, 5000) n`;
    await prisma.$executeRaw`INSERT INTO "ProductVariant" (id, "productId", title, "optionValues", "optionName", "optionValue", "priceInPaise", inventory) SELECT 'speedv' || n || '-' || s, 'speed' || n, s::text, jsonb_build_object('Size', (ARRAY['XS','S','M','L','XL','XXL'])[s], 'Color', (ARRAY['Red','Blue','Green'])[1 + n % 3]), 'Variant', s::text, 10000 + n, s % 3 FROM generate_series(1, 5000) n, generate_series(1, 6) s`;
    await prisma.$executeRawUnsafe('ANALYZE "Product", "ProductVariant"');
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      const result = await getListing({ storeId, subdomainParam: "x", base: { kind: "all" }, filters: parseListingParams({ size: "M,L", color: "red", stock: "in", page: "2" }), pageSize: 24, defaultSort: "featured" });
      times.push(performance.now() - start);
      expect([result.total, result.products.length]).toEqual([1666, 24]);
    }
    const median = times.sort((x, y) => x - y)[2];
    console.log(`listing of 5,000 products: median ${Math.round(median)} ms`);
    expect(median).toBeLessThan(1500);
  }, 60_000);
});
