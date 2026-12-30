import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { visitStore } from "../lib/request-context";

const mockedSessionUser = vi.hoisted(() => ({ id: "", email: "" }));
const mockedCart = vi.hoisted(() => ({ items: [] as { productId: string; variantId?: string; quantity: number }[] }));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => (mockedSessionUser.id ? { user: mockedSessionUser } : null)),
}));
vi.mock("@/lib/cart", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/cart")>();
  return {
    ...actual,
    getCart: vi.fn(async () => mockedCart.items),
    saveCart: vi.fn(async (_storeId: string, items: typeof mockedCart.items) => {
      mockedCart.items = items;
    }),
    clearCart: vi.fn(async () => {
      mockedCart.items = [];
    }),
  };
});
vi.mock("@/lib/request-origin", () => ({
  getOrigin: vi.fn(async () => "http://localhost:3000"),
  getWebhookOrigin: vi.fn(() => "http://localhost:3000"),
}));

import { createProductAction } from "@/lib/actions/product-actions";
import { checkoutAction } from "@/lib/actions/checkout-actions";
import { submitReviewAction } from "@/lib/actions/review-actions";
import { addToCartAction } from "@/lib/actions/cart-actions";
import { getStoreByParam } from "@/lib/store-resolution";

describe("Multi-tenant isolation (Integration)", () => {
  const suffix = `iso_${Date.now()}`;
  let userAId: string;
  let userBId: string;
  let storeAId: string;
  let storeBId: string;
  let storeBCategoryId: string;
  let storeBProductId: string;

  beforeAll(async () => {
    visitStore(`a-${suffix}`);
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });

    const userA = await prisma.user.create({
      data: { email: `a_${suffix}@test.local`, name: "Merchant A", passwordHash: "x" },
    });
    const userB = await prisma.user.create({
      data: { email: `b_${suffix}@test.local`, name: "Merchant B", passwordHash: "x" },
    });
    userAId = userA.id;
    userBId = userB.id;

    const storeA = await prisma.store.create({
      data: {
        ownerId: userAId,
        name: `Store A ${suffix}`,
        subdomain: `a-${suffix}`,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "DRAFT",
      },
    });
    const storeB = await prisma.store.create({
      data: {
        ownerId: userBId,
        name: `Store B ${suffix}`,
        subdomain: `b-${suffix}`,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeAId = storeA.id;
    storeBId = storeB.id;

    await prisma.domain.createMany({ data: [{ storeId: storeAId, hostname: `pending-${suffix}.example.com`, status: "PENDING", verificationToken: "t" }, { storeId: storeBId, hostname: `verified-${suffix}.example.com`, status: "VERIFIED", verificationToken: "t" }] });
    await prisma.storeMember.createMany({
      data: [
        { storeId: storeAId, userId: userAId, role: "OWNER", isActive: true },
        { storeId: storeBId, userId: userBId, role: "OWNER", isActive: true },
      ],
    });
    const growthPlan = await prisma.plan.findFirstOrThrow({ where: { key: "growth" } });
    await prisma.subscription.createMany({
      data: [
        { storeId: storeAId, planId: growthPlan.id, status: "ACTIVE", provider: "MOCK" },
        { storeId: storeBId, planId: growthPlan.id, status: "ACTIVE", provider: "MOCK" },
      ],
    });

    const catB = await prisma.category.create({
      data: { storeId: storeBId, name: "Secret Cat", slug: `cat-${suffix}` },
    });
    storeBCategoryId = catB.id;

    const prodB = await prisma.product.create({
      data: {
        storeId: storeBId,
        name: "Store B Item",
        slug: `item-${suffix}`,
        description: "Desc",
        priceInPaise: 25000,
        inventory: 10,
      },
    });
    storeBProductId = prodB.id;
  });

  afterAll(async () => {
    const storeIds = [storeAId, storeBId].filter(Boolean);
    const userIds = [userAId, userBId].filter(Boolean);
    if (storeIds.length > 0) {
      await prisma.review.deleteMany({ where: { product: { storeId: { in: storeIds } } } });
      await prisma.product.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.category.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.activityLog.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.subscription.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.storeMember.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
  });

  it("blocks unverified custom domains and resolves verified ones", async () => {
    const unverified = await getStoreByParam(`__customdomain__pending-${suffix}.example.com`);
    expect(unverified).toBeNull();

    const verified = await getStoreByParam(`__customdomain__verified-${suffix}.example.com`);
    expect(verified?.id).toBe(storeBId);
  });

  it("rejects cross-tenant categoryId in createProductAction", async () => {
    mockedSessionUser.id = userAId;
    mockedSessionUser.email = `a_${suffix}@test.local`;

    const fd = new FormData();
    fd.set("name", "Hijack Product");
    fd.set("description", "Desc");
    fd.set("priceRupees", "100");
    fd.set("inventory", "5");
    fd.set("categoryId", storeBCategoryId);

    const result = await createProductAction(storeAId, { error: null }, fd);
    expect(result.error).toMatch(/category/i);
  });

  it("rejects typed image addresses in createProductAction", async () => {
    mockedSessionUser.id = userAId;
    const fd = new FormData();
    fd.set("name", "XSS Product");
    fd.set("description", "Desc");
    fd.set("priceRupees", "100");
    fd.set("inventory", "5");
    fd.set("images", "javascript:alert(1)");

    const result = await createProductAction(storeAId, { error: null }, fd);
    expect(result.error).toMatch(/http/i);
  });

  it("prevents adding another store's product to Store A cart", async () => {
    mockedCart.items = [];
    const fd = new FormData();
    fd.set("quantity", "1");

    await addToCartAction(`a-${suffix}`, storeBProductId, fd);
    expect(mockedCart.items).toHaveLength(0);
  });

  it("blocks checkout on DRAFT stores", async () => {
    mockedCart.items = [{ productId: storeBProductId, quantity: 1 }];
    const fd = new FormData();
    fd.set("customerName", "Buyer");
    fd.set("customerEmail", "buyer@example.com");
    fd.set("customerPhone", "9876543210");
    fd.set("addressLine", "10 Main St");
    fd.set("city", "Pune");
    fd.set("pincode", "411001");

    const res = await checkoutAction(`a-${suffix}`, { error: null }, fd);
    expect(res.error).toMatch(/not currently accepting orders/i);
  });

  it("blocks cross-store review submission", async () => {
    const res = await submitReviewAction(`a-${suffix}`, { orderItemId: storeBProductId, authorName: "Attacker", rating: 5, comment: "Spam from outside" });
    expect(res.error).toBeTruthy();
  });

  it("rejects cross-tenant sizeChartId in createProductAction (Part A T1)", async () => {
    mockedSessionUser.id = userAId;
    mockedSessionUser.email = `a_${suffix}@test.local`;

    const chartB = await prisma.sizeChart.create({
      data: { storeId: storeBId, name: "Store B Chart", headers: ["Size"], rows: [["M"]] },
    });

    const fd = new FormData();
    fd.set("name", "Hijack Chart Product");
    fd.set("description", "Desc");
    fd.set("priceRupees", "100");
    fd.set("inventory", "5");
    fd.set("sizeChartId", chartB.id);

    const result = await createProductAction(storeAId, { error: null }, fd);
    expect(result.error).toMatch(/size chart/i);
    await prisma.sizeChart.delete({ where: { id: chartB.id } });
  });
});
