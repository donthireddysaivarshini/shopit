import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

vi.mock("@/lib/dal", () => ({
  requireStorePermission: async () => ({ user: { id: "u1" }, role: "OWNER" }),
}));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));

import { subscribeNewsletterAction } from "@/lib/actions/shop-actions";
import { visitStore } from "../lib/request-context";
import { GET as sitemapGet } from "@/app/api/storefront/[subdomain]/sitemap.xml/route";
import { GET as feedGet } from "@/app/api/storefront/[subdomain]/feeds/google.xml/route";

describe("Phase 15 SEO Sitemap, Product Feed & Newsletter (Integration)", () => {
  const suffix = `p15_${Date.now()}`;
  let userId: string;
  let storeId: string;

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P15 Owner", passwordHash: "x" },
    });
    userId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `P15 Store ${suffix}`,
        subdomain: suffix,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeId = store.id;

    await prisma.product.create({
      data: {
        storeId,
        name: "P15 Espresso",
        slug: `p15-espresso-${suffix}`,
        description: "Bold espresso",
        priceInPaise: 35000,
        inventory: 10,
      },
    });
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.newsletterSubscriber.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("serves XML sitemap and product feed and persists newsletter subscribers", async () => {
    const smRes = await sitemapGet(new Request(`http://localhost:3000/api/storefront/${suffix}/sitemap.xml`), {
      params: Promise.resolve({ subdomain: suffix }),
    });
    expect(smRes.status).toBe(200);
    expect(await smRes.text()).toContain(`p15-espresso-${suffix}`);

    const feedRes = await feedGet(new Request(`http://localhost:3000/api/storefront/${suffix}/feeds/google.xml`), {
      params: Promise.resolve({ subdomain: suffix }),
    });
    expect(feedRes.status).toBe(404); // off until the merchant switches it on; the contents: product-feed.test.ts

    visitStore(suffix);
    // The store comes from the address the shopper is on, whatever the page sends.
    expect(await subscribeNewsletterAction("another-store", " Fan@Example.com ")).toEqual({ error: null });
    expect(await subscribeNewsletterAction(suffix, "fan@example.com")).toEqual({ error: null });
    expect(await prisma.newsletterSubscriber.findMany({ where: { storeId }, select: { email: true } })).toEqual([{ email: "fan@example.com" }]);
    expect((await subscribeNewsletterAction(suffix, "not-an-email")).error).toMatch(/valid email/);
  });
});
