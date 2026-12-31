import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 1: AC-HOST-01, AC-SEO (canonical, sitemap, robots, noindex). */
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));

import { GET as robots } from "@/app/api/storefront/[subdomain]/robots.txt/route";
import { GET as sitemap } from "@/app/api/storefront/[subdomain]/sitemap.xml/route";
import { generateMetadata as homeMetadata } from "@/app/storefront/[subdomain]/page";
import { generateMetadata as productMetadata } from "@/app/storefront/[subdomain]/products/[slug]/page";
import { metadata as cartMetadata } from "@/app/storefront/[subdomain]/cart/page";
import { getCanonicalOrigin, plainExcerpt, storeMetadata } from "@/lib/storefront-seo";

describe("Storefront SEO", () => {
  let fx: TwoStoreFixture;
  const ctx = () => ({ params: Promise.resolve({ subdomain: fx.storeA.subdomain }) });
  const req = new Request("http://localhost:3000/x");

  beforeAll(async () => {
    fx = await createTwoStoreFixture("seo");
    const storeId = fx.storeA.id;
    const base = { storeId, description: "**Soft** cotton", priceInPaise: 100 };
    await prisma.product.createMany({
      data: [
        { ...base, name: "Kurta", slug: "kurta" },
        { ...base, name: "Hidden", slug: "hidden", isActive: false },
        { ...base, name: "Deleted", slug: "deleted", deletedAt: new Date() },
      ],
    });
    await prisma.page.createMany({
      data: [
        { storeId, slug: "about", title: "About", contentMd: "x" },
        { storeId, slug: "draft", title: "Draft", contentMd: "x", isPublished: false },
      ],
    });
    await prisma.policyPage.create({ data: { storeId, slug: "refund-policy", title: "Returns", contentMd: "x" } });
    await prisma.product.create({ data: { storeId: fx.storeB.id, name: "Other", slug: "other-store", description: "d", priceInPaise: 1 } });
  });
  afterAll(() => fx.cleanup());

  it("lists only published items of this store", async () => {
    const xml = await (await sitemap(req, ctx())).text();
    const origin = `http://${fx.storeA.subdomain}.localhost:3000`;
    for (const p of ["/products/kurta", "/pages/about", "/policies/refund-policy", "/contact"]) expect(xml).toContain(`${origin}${p}<`);
    for (const p of ["hidden", "deleted", "draft", "other-store"]) expect(xml).not.toContain(p);
  });

  it("keeps private pages out of search", async () => {
    const txt = await (await robots(req, ctx())).text();
    for (const p of ["/cart", "/checkout", "/account", "/order", "/preview"]) expect(txt).toContain(`Disallow: ${p}\n`);
    expect(cartMetadata.robots).toEqual({ index: false, follow: false });
    const filtered = await homeMetadata({ searchParams: Promise.resolve({ sort: "price-asc" }) });
    expect(filtered).toMatchObject({ robots: { index: false }, alternates: { canonical: "/" } });
    expect((await homeMetadata({ searchParams: Promise.resolve({}) })).robots).toBeUndefined();
  });

  it("uses the own domain only when it is verified and serves HTTPS", async () => {
    const store = { id: fx.storeA.id, subdomain: fx.storeA.subdomain };
    const own = `http://${store.subdomain}.localhost:3000`;
    const domain = await prisma.domain.create({
      data: { storeId: store.id, hostname: `${store.subdomain.replace(/_/g, "-")}.example.com`, isPrimary: true, status: "PENDING", verificationToken: "t" },
    });
    expect(await getCanonicalOrigin(store)).toBe(own);
    await prisma.domain.update({ where: { id: domain.id }, data: { status: "VERIFIED" } });
    expect(await getCanonicalOrigin(store)).toBe(own);
    await prisma.domain.update({ where: { id: domain.id }, data: { sslStatus: "ACTIVE" } });
    expect(await getCanonicalOrigin(store)).toBe(`https://${domain.hostname}`);
  });

  it("each store has its own title, and a product its own canonical link", async () => {
    const [a, b] = await Promise.all([storeMetadata(fx.storeA.subdomain), storeMetadata(fx.storeB.subdomain)]);
    expect(a.title).not.toEqual(b.title);
    expect(JSON.stringify(a)).not.toMatch(/shopit/i);
    const params = (slug: string) => ({ params: Promise.resolve({ subdomain: fx.storeA.subdomain, slug }) });
    expect(await productMetadata(params("kurta"))).toMatchObject({
      title: "Kurta", description: "Soft cotton", alternates: { canonical: "/products/kurta" },
    });
    expect(await productMetadata(params("hidden"))).toEqual({});
  });

  it("shortens descriptions at a word", () => {
    const text = plainExcerpt("word ".repeat(100));
    expect(text.length).toBeLessThanOrEqual(156);
    expect(text.endsWith("word…")).toBe(true);
  });
});
