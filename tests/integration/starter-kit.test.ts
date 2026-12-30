import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { DEMO_STORES } from "@/lib/demo-stores";
import { cookieJar, visitStore } from "../lib/request-context";

/** A template is a finished shop: what the demo shows is what a new merchant gets, and it is theirs alone. */
const session = vi.hoisted(() => ({ id: "", email: "", name: "O", sessionVersion: 1 }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: () => unknown) => load }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/font/local", async () => ({ default: (await import("../lib/fonts-mock")).default }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({}), redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { checkoutAction } from "@/lib/actions/checkout-actions";
import { loadSampleProductsAction, removeSampleProductsAction } from "@/lib/actions/onboarding-actions";
import { registerShopperAction } from "@/lib/actions/shopper-auth-actions";
import { submitContactMessageAction } from "@/lib/actions/storefront-content-actions";
import { createStoreAction } from "@/lib/actions/store-actions";
import { loadDemoUrls } from "@/lib/demo-links";
import { loadMenus } from "@/lib/navigation";
import { buildSecurityHeadersForHost } from "@/lib/security-headers";
import { getStoreByParam } from "@/lib/store-resolution";
import { storeMetadata } from "@/lib/storefront-seo";
import { loadThemePage } from "@/lib/themes/page";
import { getThemeForEditing, saveThemeDraft } from "@/lib/themes/store-themes";
import { installDemoStores } from "../../scripts/install-demo-stores";

const run = Date.now();
const form = (values: Record<string, string>) => {
  const fd = new FormData();
  Object.entries(values).forEach(([k, v]) => fd.set(k, v));
  return fd;
};

describe("Starter kit and demo shops", () => {
  const users: string[] = [];
  const stores: string[] = [];
  const createStore = async (key: string, name: string, samples = true) => {
    const user = await prisma.user.create({ data: { email: `kit-${name}-${run}@test.local`, name } });
    users.push(user.id);
    Object.assign(session, { id: user.id, email: user.email });
    const template = await prisma.template.findUniqueOrThrow({ where: { key } });
    const subdomain = `kit-${name}-${run}`;
    await expect(createStoreAction({ error: null }, form({ name, subdomain, templateId: template.id, ...(samples ? { withSamples: "on" } : {}) }))).rejects.toThrow("REDIRECT:/dashboard/stores/");
    const store = await prisma.store.findUniqueOrThrow({ where: { subdomain } });
    stores.push(store.id);
    return store;
  };
  /** What shoppers get, once the store is open. */
  const home = async (subdomain: string) => {
    visitStore(subdomain);
    const store = (await getStoreByParam(subdomain))!;
    return (await loadThemePage(store, subdomain, "home")).sections.filter((s) => !s.empty);
  };

  beforeAll(async () => {
    await installDemoStores();
  }, 90_000);
  beforeEach(() => cookieJar.clear());
  afterAll(async () => {
    const demos = await prisma.store.findMany({ where: { subdomain: { in: Object.values(DEMO_STORES) } }, select: { id: true } });
    for (const id of [...stores, ...demos.map((d) => d.id)]) {
      await prisma.subscription.deleteMany({ where: { storeId: id } });
      await prisma.store.delete({ where: { id } });
    }
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: users } }, { email: "demo-stores@shopit.invalid" }] } });
  });

  it("a new fashion store opens as a finished shop", async () => {
    const store = await createStore("fashion", "one");
    const sections = await home(store.subdomain);
    expect(sections.map((s) => s.type).slice(0, 7)).toEqual(["hero_slider", "category_circles", "editorial_quote", "product_carousel", "brand_story", "editorial_quote", "product_carousel"]);
    const hero = sections[0] as unknown as { blocks: { settings: { heading: string; desktopImage: { url: string }; buttonLink: { href: string } } }[] };
    expect(hero.blocks.map((b) => b.settings.heading)).toEqual(["The new season.", "Colour goes with everything"]);
    expect(hero.blocks[1].settings.buttonLink.href).toBe("/category/dupattas");
    const lists = sections.filter((s) => s.type === "product_carousel") as unknown as { products: { name: string; images: unknown[] }[] }[];
    expect(lists).toHaveLength(2);
    for (const list of lists) {
      expect(list.products).toHaveLength(4);
      expect(list.products.every((p) => p.images.length > 0)).toBe(true);
    }
    expect(lists[0].products[0].name).toBe("Embroidered Festive Kurta");
    // No invented customers or history in a real merchant's shop.
    expect(sections.some((s) => s.type === "testimonials" || s.type === "brand_timeline")).toBe(false);
    const menus = await loadMenus(store.id, ["main-menu", "footer-menu"], store.subdomain);
    expect(menus.get("main-menu")!.map((m) => m.label)).toEqual(["New in", "Sarees", "Kurtas", "Dupattas", "Accessories"]);

    // Draft and published are the same, so the editor and the shop start equal.
    expect((await getThemeForEditing(store.id, "fashion")).hasChanges).toBe(false);
    const products = await prisma.product.findMany({ where: { storeId: store.id }, include: { variants: true, options: true } });
    expect(products.every((p) => p.isSample)).toBe(true);
    expect(products.find((p) => p.slug === "embroidered-festive-kurta")!.variants).toHaveLength(12);
  }, 60_000);

  it("every photo of the kits is really there, in every size", async () => {
    const assets = await prisma.mediaAsset.findMany({ where: { store: { subdomain: { in: Object.values(DEMO_STORES) } } } });
    expect(assets.length).toBeGreaterThan(20);
    for (const { url } of assets) for (const w of [320, 480, 768]) expect(existsSync(path.join(process.cwd(), "public", url.replace(/\d+\.webp$/, `${w}.webp`))), url).toBe(true);
  });

  it("two merchants with the same template change nothing for each other", async () => {
    const [a, b] = [await createStore("fashion", "left"), await createStore("fashion", "right")];
    const { document, revision } = await getThemeForEditing(a.id, "fashion");
    document.settings.colors.primary = "#0f3d3e";
    document.templates.home.sections.hero.blocks!["slide-1"].settings.heading = "Only left";
    await saveThemeDraft({ storeId: a.id, templateKey: "fashion", userId: a.ownerId }, document, revision);
    const other = await getThemeForEditing(b.id, "fashion");
    expect(JSON.stringify(other.document)).not.toMatch(/Only left|0f3d3e/);
    const media = async (id: string) => (await prisma.mediaAsset.findMany({ where: { storeId: id }, select: { id: true } })).map((m) => m.id);
    const [mediaA, mediaB] = [await media(a.id), await media(b.id)];
    expect(mediaA.filter((id) => mediaB.includes(id))).toEqual([]);
    for (const id of mediaA) expect(JSON.stringify(other.document)).not.toContain(id);

    // The samples go with one click, and only here.
    Object.assign(session, { id: a.ownerId });
    expect((await removeSampleProductsAction(a.id)).error).toBeNull();
    expect(await prisma.product.count({ where: { storeId: a.id } })).toBe(0);
    expect(await prisma.category.count({ where: { storeId: a.id } })).toBe(0);
    expect((await loadMenus(a.id, ["main-menu"], a.subdomain)).get("main-menu")!.map((m) => m.label)).toEqual(["New in"]);
    expect(await prisma.product.count({ where: { storeId: b.id } })).toBe(12);
    // A category with own products stays.
    await loadSampleProductsAction(a.id);
    const sarees = await prisma.category.findFirstOrThrow({ where: { storeId: a.id, slug: "sarees" } });
    await prisma.product.create({ data: { storeId: a.id, name: "Mine", slug: "mine", description: "d", priceInPaise: 100, categoryId: sarees.id } });
    await removeSampleProductsAction(a.id);
    expect((await prisma.category.findMany({ where: { storeId: a.id } })).map((c) => c.slug)).toEqual(["sarees"]);
  }, 60_000);

  it("a merchant can start empty", async () => {
    const store = await createStore("fashion", "empty", false);
    expect(await prisma.product.count({ where: { storeId: store.id } })).toBe(0);
  });

  it("every template has a demo shop with products, and installing again changes nothing", async () => {
    expect(Object.keys(await loadDemoUrls()).sort()).toEqual(Object.keys(DEMO_STORES).sort());
    const count = () => prisma.product.groupBy({ by: ["storeId"], where: { store: { subdomain: { in: Object.values(DEMO_STORES) } } }, _count: true, orderBy: { storeId: "asc" } });
    const before = await count();
    expect(before).toHaveLength(6);
    await installDemoStores();
    expect(await count()).toEqual(before);
    const types = (await home("demo-fashion")).map((s) => s.type);
    expect(types).toEqual(expect.arrayContaining(["hero_slider", "category_circles", "brand_story", "brand_timeline", "testimonials", "product_carousel"]));
    expect(await storeMetadata("demo-fashion")).toMatchObject({ robots: { index: false } });
  }, 60_000);

  it("nobody can register a demo name, and a demo shop takes no order", async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "fashion" } });
    expect((await createStoreAction({ error: null }, form({ name: "X", subdomain: "demo-fashion", templateId: template.id }))).error).toMatch(/reserved/);
    visitStore("demo-fashion");
    expect((await checkoutAction("demo-fashion", { error: null }, form({}))).error).toMatch(/demo shop/);
    const before = await prisma.customer.count();
    expect((await submitContactMessageAction("demo-fashion", { error: null, success: null }, form({ name: "A", email: "a@test.local", message: "Hello there" }))).error).toMatch(/demo shop/);
    expect((await registerShopperAction("demo-fashion", { error: null }, form({ email: "a@test.local", password: "long-enough-1", firstName: "A" }))).error).toBeTruthy();
    expect(await prisma.customer.count()).toBe(before);
  });

  it("only demo shops may be shown in a frame on our own pages", () => {
    const csp = (subdomain: string) => buildSecurityHeadersForHost({ kind: "store_subdomain", hostname: `${subdomain}.localhost`, subdomain }).find((h) => h.key === "Content-Security-Policy")!.value.match(/frame-ancestors[^;]*/)![0];
    expect(csp("vana")).toBe("frame-ancestors 'self'");
    expect(csp("demo-fashion")).toMatch(/^frame-ancestors 'self' http/);
  });
});
