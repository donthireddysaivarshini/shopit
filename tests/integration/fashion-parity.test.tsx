import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/**
 * What the reference shop shows and the template lacked (comparison of 29 December 2026):
 * bestseller badge, filling timeline, initials, product video, working bag settings, photos in orders.
 */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: () => unknown) => load }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/font/local", async () => ({ default: (await import("../lib/fonts-mock")).default }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({}), redirect: vi.fn((url: string) => { throw new Error(`REDIRECT:${url}`); }), notFound: vi.fn(() => { throw new Error("NOT_FOUND"); }) }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { POST as upload } from "@/app/api/uploads/route";
import CartPage from "@/app/storefront/[subdomain]/cart/page";
import { updateProductAction } from "@/lib/actions/product-actions";
import { deleteMediaAssetAction } from "@/lib/actions/media-actions";
import { findProductCards } from "@/lib/catalog/product-cards";
import { loadProductPage } from "@/lib/catalog/product-page";
import { detectVideoMime, removeVideoPlace } from "@/lib/storage";
import { getThemeForEditing, publishTheme, saveThemeDraft } from "@/lib/themes/store-themes";
import { resolvePlaces } from "@/lib/themes/resolve";
import { fashionManifest } from "@/templates/fashion/manifest";
import type { ThemeGlobals } from "@/templates/shared/globals";
import { BrandTimeline, Testimonials } from "@/templates/shared/sections/home";
import { ProductCard } from "@/templates/shared/cards";

const mp4 = (extra = "") => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(12), Buffer.from(extra, "latin1"), Buffer.alloc(64)]);
const props = (node: ReactNode) => (isValidElement(node) ? ((node as ReactElement<{ children?: ReactNode; [key: string]: unknown }>).props) : {});

describe("The fashion template against the reference shop", () => {
  let fx: TwoStoreFixture;
  let a: string;
  const made: string[] = [];
  const send = (file: File, storeId = a) => {
    const body = new FormData();
    Object.entries({ storeId, folder: "products", file }).forEach(([k, v]) => body.set(k, v));
    return upload(new Request("http://localhost:3000/api/uploads", { method: "POST", body }));
  };
  const product = (name: string, data = {}) => prisma.product.create({ data: { storeId: a, name, slug: name.toLowerCase(), description: "d", priceInPaise: 90000, mrpInPaise: 100000, inventory: 3, publishedAt: new Date("2020-01-01"), ...data } });

  beforeAll(async () => {
    fx = await createTwoStoreFixture("par");
    a = fx.storeA.id;
    const fashion = await prisma.template.findUniqueOrThrow({ where: { key: "fashion" } });
    await prisma.store.update({ where: { id: a }, data: { templateId: fashion.id } });
  });
  beforeEach(() => {
    cookieJar.clear();
    session.id = fx.storeA.ownerId;
    visitStore(fx.storeA.subdomain);
  });
  afterAll(async () => {
    for (const key of made) await rm(path.join(process.cwd(), "public", "uploads", ...key.split("/")), { recursive: true, force: true });
    await fx.cleanup();
  });

  it("badges follow the order sold out, new, bestseller, sale", async () => {
    const best = await prisma.collection.create({ data: { storeId: a, name: "Best sellers", slug: "best-sellers", isSystem: true } });
    const rows = [await product("Gone", { inventory: 0 }), await product("Fresh", { publishedAt: new Date() }), await product("Loved"), await product("Cheap")];
    await prisma.productCollection.createMany({ data: rows.slice(0, 3).map((p, position) => ({ productId: p.id, collectionId: best.id, position })) });
    const cards = await findProductCards(a, fx.storeA.subdomain, { take: 9 });
    const card = { showBadges: true, imageRatio: "3/4" };
    const badge = (name: string) => renderToStaticMarkup(<ProductCard product={cards.find((c) => c.name === name)!} globals={{ productCard: card } as unknown as ThemeGlobals} />).match(/<span class="absolute top-0[^>]*>([^<]*)</)?.[1];
    expect(["Gone", "Fresh", "Loved", "Cheap"].map(badge)).toEqual(["Sold out", "New", "Bestseller", "10% off"]);
  });

  it("customer quotes can come from featured reviews; only those are called verified", async () => {
    const p = await product("Praised");
    const review = (comment: string, data = {}) => prisma.review.create({ data: { storeId: a, productId: p.id, rating: 5, comment, authorName: "Meera", authorLocation: "Kochi", status: "APPROVED", isApproved: true, isVerifiedBuyer: true, isFeatured: true, ...data } });
    await review("Worn to three weddings");
    await review("Waiting", { status: "PENDING" });
    await review("Not chosen", { isFeatured: false });
    const document = structuredClone((await getThemeForEditing(a, "fashion")).document);
    const [sectionId] = Object.entries(document.templates.home.sections).find(([, x]) => x.type === "testimonials")!;
    const quotes = async (source: string) => {
      Object.assign(document.templates.home.sections[sectionId], { disabled: false });
      document.templates.home.sections[sectionId].settings.source = source;
      const { sections } = await resolvePlaces(fashionManifest, document, ["home"], { store: { id: a, name: "A", freeShippingThresholdInPaise: 0 }, subdomainParam: fx.storeA.subdomain, preview: false });
      const found = sections.home.find((x) => x.type === "testimonials");
      return found ? renderToStaticMarkup(<Testimonials section={found as never} globals={{} as never} preview={false} promises={[]} />) : "";
    };
    const html = await quotes("reviews");
    expect(html).toContain("Worn to three weddings");
    expect(html).toContain("Kochi, verified buyer");
    expect(html).not.toMatch(/Waiting|Not chosen/);
    expect(await quotes("own")).not.toMatch(/verified buyer|three weddings/);
  });

  it("the timeline is complete without script, and a testimonial without a photo shows an initial", () => {
    const frame = { colorScheme: "default", paddingTop: "none", paddingBottom: "none", visibility: "all", animate: false };
    const journey = { id: "j", settings: { ...frame, heading: "Journey", eyebrow: "", stageLabel: "Stage" }, blocks: ["Weave", "Dye"].map((title) => ({ id: title, settings: { title, text: "" } })) };
    const html = renderToStaticMarkup(<BrandTimeline section={journey as never} globals={{} as never} preview={false} promises={[]} />);
    expect(html).toContain("scaleY(var(--filled, 1))");
    expect(html.match(/data-stage/g)).toHaveLength(2);
    expect(html).not.toContain("data-lit");
    const love = { id: "t", settings: { ...frame, heading: "Love", eyebrow: "", layout: "grid", showRating: true, showPhoto: true }, blocks: [{ id: "1", settings: { quote: "Lovely", name: " élodie", location: "Pune", rating: 5, photo: null } }] };
    const quotes = renderToStaticMarkup(<Testimonials section={love as never} globals={{} as never} preview={false} promises={[]} />);
    expect(quotes).toMatch(/aria-hidden="true"[^>]*>É</);
    expect(quotes).not.toMatch(/verified/i);
  });

  it("the merchant's settings and sections of the bag page are used", async () => {
    const theme = await getThemeForEditing(a, "fashion");
    const document = structuredClone(theme.document);
    const actor = { storeId: a, templateKey: "fashion", userId: fx.storeA.ownerId };
    document.templates.cart.sections.main.settings = { showFreeShippingBar: false, showCoupon: false };
    document.templates.cart.sections.extra = { type: "product_carousel", settings: { heading: "Goes well with it", collection: "handle:best-sellers" } } as never;
    document.templates.cart.order.push("extra");
    expect((await saveThemeDraft(actor, document, theme.revision)).revision).toBeGreaterThan(theme.revision);
    await publishTheme(actor);
    const page = await CartPage({ params: Promise.resolve({ subdomain: fx.storeA.subdomain }) });
    const sections = props(props(page).children as ReactNode) as { sections: { type: string; settings: Record<string, unknown> }[]; main: object };
    expect(sections.sections.map((s) => s.type)).toEqual(["cart_main", "product_carousel"]);
    expect(sections.sections[0].settings).toMatchObject({ showFreeShippingBar: false, showCoupon: false });
    expect(Object.keys(sections.main)).toEqual(["cart_main"]);
  });

  it("a video is checked, stored without its place, shown for its product and protected from other stores", async () => {
    expect((await send(new File([new Uint8Array(Buffer.from("not a video at all"))], "x.mp4", { type: "video/mp4" }))).status).toBe(400);
    session.id = fx.storeB.ownerId;
    expect((await send(new File([new Uint8Array(mp4())], "x.mp4", { type: "video/mp4" }))).status).toBe(403);
    session.id = fx.storeA.ownerId;
    const res = await send(new File([new Uint8Array(mp4("\u00a9xyz +12.9716+077.5946/"))], "x.mp4", { type: "video/mp4" }));
    expect(res.status).toBe(201);
    const { mediaId, url } = (await res.json()) as { mediaId: string; url: string };
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: mediaId } });
    made.push(asset.storageKey);
    expect(asset).toMatchObject({ kind: "VIDEO", mimeType: "video/mp4", storeId: a });
    const stored = await readFile(path.join(process.cwd(), "public", ...url.split("/").filter(Boolean)));
    expect(stored.toString("latin1")).not.toMatch(/12\.9716|\u00a9xyz/);

    const p = await product("Moving");
    const save = (videoMediaId: string) => {
      const fd = new FormData();
      Object.entries({ name: "Moving", description: "d", priceRupees: "900", videoMediaId }).forEach(([k, v]) => fd.set(k, v));
      return updateProductAction(a, p.id, { error: null }, fd).then((r) => r?.error ?? null, (e: Error) => (e.message.startsWith("REDIRECT") ? null : Promise.reject(e)));
    };
    const foreign = await prisma.mediaAsset.create({ data: { storeId: fx.storeB.id, kind: "VIDEO", url: "/uploads/b.mp4" } });
    const photo = await prisma.mediaAsset.create({ data: { storeId: a, url: "/uploads/a.webp" } });
    for (const wrong of [foreign.id, photo.id]) expect(await save(wrong)).toMatch(/video no longer exists/);
    expect(await save(mediaId)).toBeNull();
    expect((await loadProductPage(a, (await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).slug, 0))?.video).toEqual({ url });
    expect(await deleteMediaAssetAction(a, mediaId)).toMatchObject({ ok: false, usedIn: [{ label: 'Product "Moving"' }] });
    expect(await save("")).toBeNull();
    expect(await deleteMediaAssetAction(a, mediaId)).toEqual({ ok: true });
  });

  it("knows videos by their content", () => {
    const brand = (b: string) => Buffer.concat([Buffer.alloc(4), Buffer.from(`ftyp${b}`), Buffer.alloc(8)]);
    expect([detectVideoMime(mp4()), detectVideoMime(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(12)])), detectVideoMime(brand("qt  ")), detectVideoMime(brand("avif")), detectVideoMime(Buffer.alloc(3))]).toEqual(["video/mp4", "video/webm", null, null, null]);
    const before = mp4("a loci b");
    expect(removeVideoPlace(before)).toHaveLength(before.length);
    expect(fashionManifest.sections.cart_main.settings.map((s: { id: string }) => s.id)).toEqual(["showFreeShippingBar", "showCoupon"]);
  });
});
