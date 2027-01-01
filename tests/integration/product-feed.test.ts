import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 14, IN-33: the product list for Google, through the real address and the real action. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { GET } from "@/app/api/storefront/[subdomain]/feeds/google.xml/route";
import { saveProductFeedAction } from "@/lib/actions/tracking-actions";
import { feedHealth, feedSettingsSchema, validGtin } from "@/lib/feed/google";

describe("Product feed for Google", () => {
  let fx: TwoStoreFixture;
  let a: string;
  const get = async (sub = fx.storeA.subdomain) => {
    const res = await GET(new Request("http://x.test"), { params: Promise.resolve({ subdomain: sub }) });
    const xml = await res.text();
    const items = [...xml.matchAll(/<item>(.*?)<\/item>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/<g:(\w+)>(.*?)<\/g:\1>/g)].reverse().map((x) => [x[1], x[2]])));
    return { status: res.status, xml, items };
  };
  const make = async (slug: string, data: object, photos: { url: string; colour?: string }[], storeId = a) => {
    const p = await prisma.product.create({ data: { storeId, name: slug, slug, description: "d", priceInPaise: 100000, inventory: 5, ...data } });
    const option = photos.some((x) => x.colour) ? await prisma.productOption.create({ data: { productId: p.id, name: "Color", position: 0 } }) : null;
    for (const [position, { url, colour }] of photos.entries()) {
      const media = await prisma.mediaAsset.create({ data: { storeId, url } });
      const value = colour && option ? await prisma.productOptionValue.create({ data: { optionId: option.id, value: colour, position } }) : null;
      await prisma.productMedia.create({ data: { storeId, productId: p.id, mediaId: media.id, position, ...(value ? { shownFor: { create: { optionValueId: value.id } } } : {}) } });
    }
    return p;
  };
  const variant = (Size: string, Color: string, more = {}) => ({ title: `${Size} / ${Color}`, optionName: "Variant", optionValue: `${Size} / ${Color}`, optionValues: { Size, Color }, inventory: 3, ...more });

  beforeAll(async () => {
    fx = await createTwoStoreFixture("feed");
    a = fx.storeA.id;
    session.id = fx.storeA.ownerId;
    await make("kurta", { name: "Kurta <b>&\u0007 co", description: "**Soft** cotton", brand: "Loom", mrpInPaise: 150000, variants: { create: [variant("M", "Red", { priceInPaise: 120000, barcode: "4006381333931" }), variant("L", "Blue", { inventory: 0, sku: "K-L" }), variant("S", "Blue", { isActive: false })] } }, [{ url: "https://cdn.test/red.webp", colour: "Red" }, { url: "/uploads/blue.webp", colour: "Blue" }]);
    await make("stole", { customFields: { gender: "Unisex", age_group: "nonsense" }, trackInventory: false, inventory: 0 }, [{ url: "/uploads/stole.webp" }]);
    await make("no-photo", {}, []);
    await make("draft", { status: "DRAFT", isActive: false }, [{ url: "/x.webp" }]);
    await make("sample", { isSample: true }, [{ url: "/x.webp" }]);
    await make("foreign", {}, [{ url: "/x.webp" }], fx.storeB.id);
  });
  afterAll(() => fx.cleanup());

  it("is off until the owner switches it on", async () => {
    expect((await get()).status).toBe(404);
    expect(await saveProductFeedAction(a, { isEnabled: true, gender: "female", ageGroup: "adult", googleCategory: "Apparel & Accessories" })).toEqual({ error: null, success: "Saved." });
    expect((await get()).status).toBe(200);
    expect((await get(fx.storeB.subdomain)).status).toBe(404);
  });

  it("lists each variant with its own price, photo, size, colour and stock", async () => {
    const { items, xml } = await get();
    expect(items).toHaveLength(3);
    const red = items.find((i) => i.color === "Red")!;
    expect(red).toMatchObject({ size: "M", price: "1500.00 INR", sale_price: "1200.00 INR", availability: "in_stock", image_link: "https://cdn.test/red.webp", gtin: "4006381333931", brand: "Loom", gender: "female", age_group: "adult", condition: "new", google_product_category: "Apparel &amp; Accessories" });
    expect(red.title).toBe("Kurta &lt;b&gt;&amp; co - M - Red");
    expect(red.link).toContain(`/products/kurta?variant=${red.id}`);
    const blue = items.find((i) => i.color === "Blue")!;
    expect(blue).toMatchObject({ availability: "out_of_stock", mpn: "K-L", item_group_id: red.item_group_id });
    expect(blue.image_link).toMatch(/^https?:\/\/.*\/uploads\/blue\.webp$/);
    const stole = items.find((i) => i.title === "stole")!;
    expect(stole).toMatchObject({ gender: "unisex", age_group: "adult", availability: "in_stock", price: "1000.00 INR", identifier_exists: "no" });
    expect(stole.sale_price).toBeUndefined();
    expect(xml).not.toMatch(/foreign|draft|sample|no-photo|\u0007/);
  });

  it("tells the merchant what is left out and what is missing", async () => {
    const health = await feedHealth({ id: a, name: "A", origin: "https://a.test" }, feedSettingsSchema.parse({}));
    expect(health).toMatchObject({ items: 3, leftCount: 1, left: [{ name: "no-photo", reason: "no photo" }], incompleteCount: 2 });
    expect(health.incomplete.find((p) => p.name === "stole")!.missing).toEqual(["colour", "size", "age group"]);
    expect([validGtin("4006381333931"), validGtin("4006381333932"), validGtin("123"), validGtin(null)]).toEqual(["4006381333931", null, null, null]);
  });
});
