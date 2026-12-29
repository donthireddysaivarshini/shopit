import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

vi.mock("@/lib/dal", () => ({
  requireStorePermission: async () => ({ user: { id: "u1" }, role: "OWNER" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));

import { subscribeNewsletterAction } from "@/lib/actions/marketing-actions";
import { GET as sitemapGet } from "@/app/api/storefront/[subdomain]/sitemap.xml/route";
import { GET as feedGet } from "@/app/api/storefront/[subdomain]/feed.xml/route";

describe("Phase 15 SEO Sitemap, Product Feed & Newsletter (Integration)", () => {
  const suffix = `p15_${Date.now()}`;
  let userId: string;
  let storeId: string;

  beforeAll(async () => {
    const template = await prisma.template.findFirstOrThrow();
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

    const feedRes = await feedGet(new Request(`http://localhost:3000/api/storefront/${suffix}/feed.xml`), {
      params: Promise.resolve({ subdomain: suffix }),
    });
    expect(feedRes.status).toBe(200);
    expect(await feedRes.text()).toContain("350.00 INR");

    const sub = await subscribeNewsletterAction(storeId, "fan@example.com");
    expect(sub.ok).toBe(true);
    const bad = await subscribeNewsletterAction(storeId, "not-an-email");
    expect(bad.ok).toBe(false);
  });
});
