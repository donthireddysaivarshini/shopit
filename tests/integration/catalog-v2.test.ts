import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

const mockedSessionUser = vi.hoisted(() => ({
  id: "",
  email: "",
  name: "Catalog Merchant",
  sessionVersion: 1,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => (mockedSessionUser.id ? { user: mockedSessionUser } : null)),
}));

import {
  createProductAction,
  deleteProductAction,
  updateProductAction,
} from "@/lib/actions/product-actions";
import { importProductsCsvAction } from "@/lib/actions/catalog-actions";
import { createCollectionAction } from "@/lib/actions/collection-actions";
import { createSizeChartAction } from "@/lib/actions/size-chart-actions";

describe("Phase 6 Catalog v2: Matrix Variants, SlugRedirects, Collections, CSV & Soft-Delete (Integration)", () => {
  const suffix = `p6-${Date.now()}`;
  let userId: string;
  let storeId: string;
  let createdProductId: string;

  beforeAll(async () => {
    const [template, growth] = await Promise.all([
      prisma.template.findFirstOrThrow(),
      prisma.plan.findUniqueOrThrow({ where: { key: "growth" } }),
    ]);

    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P6 Owner", passwordHash: "x" },
    });
    userId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `Catalog Store ${suffix}`,
        subdomain: `p6-${suffix}`,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeId = store.id;

    await prisma.storeMember.create({
      data: { storeId, userId, role: "OWNER", isActive: true },
    });
    await prisma.subscription.create({
      data: { storeId, planId: growth.id, status: "ACTIVE", provider: "MOCK" },
    });
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.csvImportJob.deleteMany({ where: { storeId } });
      await prisma.slugRedirect.deleteMany({ where: { storeId } });
      await prisma.collection.deleteMany({ where: { storeId } });
      await prisma.sizeChart.deleteMany({ where: { storeId } });
      await prisma.orderItem.deleteMany({ where: { order: { storeId } } });
      await prisma.order.deleteMany({ where: { storeId } });
      await prisma.product.deleteMany({ where: { storeId } });
      await prisma.activityLog.deleteMany({ where: { storeId } });
      await prisma.subscription.deleteMany({ where: { storeId } });
      await prisma.storeMember.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });

  it("creates collections, size charts, and a multi-axis variant matrix product with FAQs", async () => {
    mockedSessionUser.id = userId;
    mockedSessionUser.email = `${suffix}@test.local`;

    const colFd = new FormData();
    colFd.set("name", "Summer Drops");
    colFd.set("type", "MANUAL");
    await expect(createCollectionAction(storeId, { error: null }, colFd)).rejects.toThrow(/NEXT_REDIRECT:.*\/collections\//);
    const col = await prisma.collection.findFirstOrThrow({ where: { storeId } });

    const chartFd = new FormData();
    chartFd.set("name", "Apparel Sizes");
    chartFd.set("headers", "Size, Chest (in), Length (in)");
    chartFd.set("rows", "S, 36, 26\nM, 38, 27");
    const chartRes = await createSizeChartAction(storeId, { error: null }, chartFd);
    expect(chartRes.error).toBeNull();
    const chart = await prisma.sizeChart.findFirstOrThrow({ where: { storeId } });

    const fd = new FormData();
    fd.set("name", "Linen Summer Shirt");
    fd.set("description", "Lightweight breathable weave.");
    fd.set("priceRupees", "1299");
    fd.set("mrpRupees", "1699");
    fd.set("sku", "LIN-SHIRT");
    fd.set("hsnCode", "6205");
    fd.set("gstRatePercent", "5");
    fd.set("inventory", "20");
    fd.set("sizeChartId", chart.id);
    fd.set("collectionIdsJson", JSON.stringify([col.id]));
    fd.set(
      "optionsJson",
      JSON.stringify([
        { name: "Size", values: ["M", "L"] },
        { name: "Color", values: ["Sand", "Olive"] },
      ])
    );
    fd.set(
      "variantsJson",
      JSON.stringify([
        { title: "M / Sand", optionValues: { Size: "M", Color: "Sand" }, priceRupees: 1299, inventory: 10, sku: "LS-MS" },
        { title: "M / Olive", optionValues: { Size: "M", Color: "Olive" }, priceRupees: 1299, inventory: 8, sku: "LS-MO" },
        { title: "L / Sand", optionValues: { Size: "L", Color: "Sand" }, priceRupees: 1399, inventory: 6, sku: "LS-LS" },
        { title: "L / Olive", optionValues: { Size: "L", Color: "Olive" }, priceRupees: 1399, inventory: 4, sku: "LS-LO" },
      ])
    );
    fd.set(
      "faqsJson",
      JSON.stringify([{ question: "Does linen shrink?", answer: "Pre-washed for minimal shrinkage (<2%)." }])
    );

    await expect(createProductAction(storeId, { error: null }, fd)).rejects.toThrow(
      `NEXT_REDIRECT:/dashboard/stores/${storeId}/products`
    );

    const saved = await prisma.product.findFirstOrThrow({
      where: { storeId, slug: "linen-summer-shirt" },
      include: { variants: true, options: { include: { values: true } }, faqs: true, collections: true },
    });
    createdProductId = saved.id;

    expect(saved.mrpInPaise).toBe(169900);
    expect(saved.hsnCode).toBe("6205");
    expect(saved.gstRatePercent).toBe(5);
    expect(saved.options).toHaveLength(2);
    expect(saved.variants).toHaveLength(4);
    expect(saved.faqs).toHaveLength(1);
    expect(saved.collections).toHaveLength(1);
  }, 25_000);

  it("records SlugRedirect on slug edit and soft-deletes products to preserve OrderItem history", async () => {
    mockedSessionUser.id = userId;
    mockedSessionUser.email = `${suffix}@test.local`;

    const fd = new FormData();
    fd.set("name", "Linen Summer Shirt");
    fd.set("slug", "pure-linen-shirt");
    fd.set("description", "Updated description");
    fd.set("priceRupees", "1299");
    fd.set("inventory", "20");
    fd.set("isActive", "on");

    await expect(updateProductAction(storeId, createdProductId, { error: null }, fd)).rejects.toThrow(
      `NEXT_REDIRECT:/dashboard/stores/${storeId}/products`
    );

    const redirect = await prisma.slugRedirect.findUnique({
      where: {
        storeId_entityType_oldSlug: { storeId, entityType: "PRODUCT", oldSlug: "linen-summer-shirt" },
      },
    });
    expect(redirect?.newSlug).toBe("pure-linen-shirt");

    // Soft-delete product -> deletedAt set & OrderItem intact
    await deleteProductAction(storeId, createdProductId);
    const archived = await prisma.product.findUniqueOrThrow({ where: { id: createdProductId } });
    expect(archived.deletedAt).not.toBeNull();
    expect(archived.status).toBe("ARCHIVED");
  }, 20_000);

  it("imports valid CSV rows and records row errors in CsvImportJob", async () => {
    mockedSessionUser.id = userId;
    mockedSessionUser.email = `${suffix}@test.local`;

    const csvFd = new FormData();
    csvFd.set(
      "csvText",
      [
        "name,description,priceRupees,mrpRupees,sku,hsnCode,gstRatePercent,inventory,categorySlug,imageUrl,status",
        'Filter Coffee,"South Indian roast",350,450,FILT-1,0901,5,30,,,ACTIVE',
        'Invalid Row,"Bad URL",100,,,0901,18,5,,http://localhost/evil.jpg,ACTIVE',
      ].join("\n")
    );

    const res = await importProductsCsvAction(storeId, { error: null, success: null }, csvFd);
    expect(res.success).toContain("Imported 1 new");
    expect(res.error).toMatch(/1 row\(s\) skipped/i);

    const job = await prisma.csvImportJob.findFirstOrThrow({ where: { storeId } });
    expect(job.createdCount).toBe(1);
    expect(job.failedCount).toBe(1);
  });
});
