import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 3: AC-CAT-05, CAT-06, and the product list. */
const session = vi.hoisted(() => ({ id: "", email: "", name: "Owner", sessionVersion: 1 }));
const later = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
const download = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: (work: () => Promise<unknown>) => later.push(work) }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => (session.id ? { user: session } : null)) }));
vi.mock("@/lib/public-fetch", () => ({ fetchPublicFile: download }));

import { GET as exportCsv } from "@/app/api/stores/[storeId]/products/export/route";
import { importProductsCsvAction, startProductImportAction } from "@/lib/actions/catalog-actions";
import { planProductImport, runProductImport } from "@/lib/catalog/product-import";
import { listProducts } from "@/lib/catalog/product-list";

describe("Phase 3: product spreadsheets", () => {
  let fx: TwoStoreFixture;
  let storeId: string;

  const upload = async (csv: string | Buffer) => {
    const fd = new FormData();
    fd.set("file", new File([typeof csv === "string" ? csv : new Uint8Array(csv)], "p.csv"));
    const outcome = await importProductsCsvAction(storeId, { error: null }, fd).catch((e: Error) => e.message);
    return typeof outcome === "string" ? { jobId: outcome.split("job=")[1], error: null } : { jobId: "", error: outcome.error };
  };
  const importNow = async (csv: string) => {
    const { jobId } = await upload(csv);
    expect((await startProductImportAction(storeId, jobId)).error).toBeNull();
    for (const work of later.splice(0)) await work();
    return prisma.csvImportJob.findUniqueOrThrow({ where: { id: jobId } });
  };
  const bySlug = (slug: string) =>
    prisma.product.findFirstOrThrow({ where: { storeId, slug }, include: { variants: { orderBy: { sortOrder: "asc" } }, media: { orderBy: { position: "asc" } }, options: { orderBy: { position: "asc" }, include: { values: { orderBy: { position: "asc" } } } } } });
  const exported = async () => (await exportCsv(new Request("http://x"), { params: Promise.resolve({ storeId }) })).text();

  beforeAll(async () => {
    fx = await createTwoStoreFixture("p3csv");
    storeId = fx.storeA.id;
    session.id = fx.storeA.ownerId;
    const plan = await prisma.plan.findUniqueOrThrow({ where: { key: "scale" } }).catch(() => prisma.plan.findUniqueOrThrow({ where: { key: "growth" } }));
    await prisma.subscription.create({ data: { storeId, planId: plan.id, status: "ACTIVE" } });
    const photo = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#123456" } }).png().toBuffer();
    download.mockImplementation(async (url: string) => {
      if (url.includes("broken")) throw new Error("The website answered with error 404.");
      return photo;
    });
  });
  afterAll(async () => {
    const { rm } = await import("node:fs/promises");
    await rm(`public/uploads/stores/${storeId}`, { recursive: true, force: true });
    await prisma.subscription.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  const KURTA = [
    "name,slug,description,option1Name,option1Value,option2Name,option2Value,priceRupees,mrpRupees,inventory,sku,imageUrls,tags",
    'Kurta,kurta,"Soft, light',
    'and airy",Size,M,Color,Red,999,1299,5,K-M-R,https://img.example/a.png | https://img.example/broken.png,"Cotton, daily"',
    ",kurta,,Size,L,Color,Red,899,1299,3,K-L-R,,",
    "Scarf,scarf,Silk,,,,,499,,7,SC,,",
  ].join("\n");

  it("shows what would happen and changes nothing until the merchant agrees", async () => {
    const { jobId } = await upload(`${KURTA}\nBad,bad,d,,,,,abc,,1,,,\nWorse,worse,d,Size,,,,5,,1,,,`);
    const job = await prisma.csvImportJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job).toMatchObject({ status: "PENDING", totalRows: 5, failedCount: 2 });
    const plan = await planProductImport(storeId, job.source!);
    expect(plan.products.map((p) => [p.slug, p.existingId])).toEqual([["kurta", null], ["scarf", null]]);
    expect(plan.issues.map((i) => i.line)).toEqual([6, 7]);
    expect(await prisma.product.count({ where: { storeId } })).toBe(0);
  });

  it("imports variants, photos and stock, and reports the photo that could not be loaded", async () => {
    const job = await importNow(KURTA);
    expect(job).toMatchObject({ status: "COMPLETED", createdCount: 2, updatedCount: 0, failedCount: 0, source: null });
    expect(job.errorRows).toMatchObject([{ line: 2, message: expect.stringContaining("broken.png") }]);
    const kurta = await bySlug("kurta");
    expect(kurta).toMatchObject({ description: "Soft, light\nand airy", tags: ["cotton", "daily"], priceInPaise: 89900, status: "ACTIVE" });
    expect(kurta.variants.map((v) => [v.title, v.priceInPaise, v.inventory, v.sku])).toEqual([["M / Red", 99900, 5, "K-M-R"], ["L / Red", 89900, 3, "K-L-R"]]);
    expect(kurta.media).toHaveLength(1);
    expect(kurta.images[0]).toMatch(/^\/uploads\//);
  });

  it("the same file again makes no copies and no stock history", async () => {
    const before = await bySlug("kurta");
    const [photos, moves] = [await prisma.mediaAsset.count({ where: { storeId } }), await prisma.stockMovement.count({ where: { storeId } })];
    expect(await importNow(KURTA)).toMatchObject({ createdCount: 0, updatedCount: 2 });
    const after = await bySlug("kurta");
    expect(after.variants.map((v) => v.id)).toEqual(before.variants.map((v) => v.id));
    expect(await prisma.mediaAsset.count({ where: { storeId } })).toBe(photos);
    expect(await prisma.stockMovement.count({ where: { storeId } })).toBe(moves);
    expect(await prisma.product.count({ where: { storeId } })).toBe(2);
  });

  it("changes only what the file contains", async () => {
    await prisma.product.update({ where: { id: (await bySlug("scarf")).id }, data: { brand: "Loom", costInPaise: 100, customFields: { care: "Dry clean" }, isActive: false, status: "DRAFT" } });
    await importNow("slug,priceRupees\nscarf,550");
    expect(await bySlug("scarf")).toMatchObject({ priceInPaise: 55000, inventory: 7, brand: "Loom", costInPaise: 100, customFields: { care: "Dry clean" }, status: "DRAFT", description: "Silk" });

    await importNow("slug,option1Name,option1Value,option2Name,option2Value,inventory\nkurta,Size,M,Color,Red,9");
    const kurta = await bySlug("kurta");
    expect(kurta.variants.map((v) => [v.title, v.isActive, v.inventory])).toEqual([["M / Red", true, 9], ["L / Red", true, 3]]);
    expect(await prisma.stockMovement.findMany({ where: { storeId, reason: "IMPORT" } })).toMatchObject([{ delta: 4, balanceAfter: 9, referenceType: "CSV_IMPORT" }]);
    expect((await planProductImport(storeId, "slug,inventory\nkurta,4")).issues[0].message).toMatch(/has variants/);
  });

  it("an exported file can be imported again without changing anything", async () => {
    await prisma.product.update({ where: { id: (await bySlug("scarf")).id }, data: { description: "=HYPERLINK(1)\n- soft" } });
    const file = await exported();
    expect(file).toContain("'=HYPERLINK");
    const state = async () => JSON.stringify([await bySlug("kurta"), await bySlug("scarf")], (k, v) => (k === "updatedAt" ? undefined : v));
    const before = await state();
    expect(await importNow(file)).toMatchObject({ createdCount: 0, updatedCount: 2, failedCount: 0, errorRows: [] });
    expect(await state()).toBe(before);
  });

  it("refuses files it cannot read, and another store's job", async () => {
    expect((await upload(Buffer.from([80, 75, 3, 4, 0, 0]))).error).toMatch(/not a CSV/);
    const messages = async (csv: string) => (await planProductImport(storeId, csv)).issues.map((i) => i.message).join();
    expect(await messages("name,colour\na,b")).toMatch(/Unknown column: colour/);
    expect(await messages("price\n1")).toMatch(/"name" or "slug"/);
    expect(await messages("name,priceRupees\nTwin,5\nTwin,6")).toMatch(/same product address/);
    expect(await messages("name,priceRupees,categorySlug\nX,5,nowhere")).toMatch(/no category/);
    const foreign = await prisma.csvImportJob.create({ data: { storeId: fx.storeB.id, source: "name\nx" } });
    expect((await startProductImportAction(storeId, foreign.id)).error).toMatch(/already started/);
    await expect(startProductImportAction(fx.storeB.id, foreign.id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("starts an import once, stops at the plan limit, and says so for each row", async () => {
    const { jobId } = await upload("name,priceRupees\nOne more,5\nTwo more,5");
    const plan = await prisma.plan.create({ data: { key: `tiny-${Date.now()}`, name: "Tiny", priceInPaise: 0, features: [], entitlements: { maxProducts: 3 } } as never });
    const { planId } = await prisma.subscription.findUniqueOrThrow({ where: { storeId } });
    await prisma.subscription.update({ where: { storeId }, data: { planId: plan.id } });
    const starts = await Promise.all([startProductImportAction(storeId, jobId), startProductImportAction(storeId, jobId)]);
    expect(starts.filter((s) => s.error === null)).toHaveLength(1);
    for (const work of later.splice(0)) await work();
    await runProductImport(jobId); // a second run of a finished job does nothing
    const job = await prisma.csvImportJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job).toMatchObject({ createdCount: 1, failedCount: 1, errorRows: [{ line: 3, message: expect.stringMatching(/up to 3 products/) }] });
    await prisma.subscription.update({ where: { storeId }, data: { planId } });
    await prisma.plan.delete({ where: { id: plan.id } });
  });

  it("checks and imports 1,000 rows, and the list shows them page by page", async () => {
    const plan = await prisma.plan.create({ data: { key: `big-${Date.now()}`, name: "Big", priceInPaise: 0, features: [], entitlements: { maxProducts: 5000 } } as never });
    const { planId } = await prisma.subscription.findUniqueOrThrow({ where: { storeId } });
    await prisma.subscription.update({ where: { storeId }, data: { planId: plan.id } });
    const rows = Array.from({ length: 1000 }, (_, i) => `Bulk ${i},${i % 100 === 99 ? "oops" : 10 + i},${i % 3},bulk`);
    const job = await importNow(["name,priceRupees,inventory,tags", ...rows].join("\n"));
    expect(job).toMatchObject({ status: "COMPLETED", createdCount: 990, failedCount: 10 });
    expect((job.errorRows as { line: number }[]).map((r) => r.line)).toEqual(Array.from({ length: 10 }, (_, i) => 101 + i * 100));

    const all = await listProducts(storeId, { tag: "Bulk", page: "2" });
    expect([all.total, all.items.length, all.page, all.pages]).toEqual([990, 25, 2, 40]);
    const [inStock, out] = [await listProducts(storeId, { tag: "bulk", stock: "in" }), await listProducts(storeId, { tag: "bulk", stock: "out" })];
    expect(inStock.total + out.total).toBe(990);
    expect((await listProducts(storeId, { q: "k-m-r" })).items.map((p) => p.slug)).toEqual(["kurta"]);
    expect((await listProducts(storeId, { stock: "low", q: "kurta" })).total).toBe(1);
    await prisma.subscription.update({ where: { storeId }, data: { planId } });
    await prisma.plan.delete({ where: { id: plan.id } });
  }, 90_000);
});
