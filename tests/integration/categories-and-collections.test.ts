import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 3: AC-CAT-02, AC-CAT-03, AC-CAT-04. */
const session = vi.hoisted(() => ({ id: "", email: "", name: "Owner", sessionVersion: 1 }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => (session.id ? { user: session } : null)) }));

import { createCategoryAction, deleteCategoryAction, reorderCategoriesAction, updateCategoryAction } from "@/lib/actions/category-actions";
import { createCollectionAction, deleteCollectionAction, setCollectionProductsAction, updateCollectionAction } from "@/lib/actions/collection-actions";
import { updateProductAction } from "@/lib/actions/product-actions";
import { createSizeChartAction, deleteSizeChartAction, updateSizeChartAction } from "@/lib/actions/size-chart-actions";
import { createSystemCollectionsTx, refreshAllCollections, refreshStoreCollections } from "@/lib/catalog/collections";
import { loadMenuCard } from "@/lib/themes/section-data";

const DAY = 86_400_000;
const ok = { error: null };

function form(entries: Record<string, unknown>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, typeof v === "string" ? v : JSON.stringify(v));
  return fd;
}

describe("Phase 3: categories and collections", () => {
  let fx: TwoStoreFixture;
  let storeId: string;
  let n = 0;

  const category = (slug: string) => prisma.category.findFirstOrThrow({ where: { storeId, slug } });
  const addCategory = (name: string, more = {}) => createCategoryAction(storeId, ok, form({ name, ...more }));
  const product = (name: string, data: Record<string, unknown> = {}, inStore = storeId) =>
    prisma.product.create({
      data: { storeId: inStore, name, slug: `${name.toLowerCase()}-${++n}`, description: "d", priceInPaise: 100000, inventory: 5, publishedAt: new Date(), ...data },
    });
  const addCollection = async (name: string, entries: Record<string, unknown>) => {
    const outcome = await createCollectionAction(storeId, ok, form({ name, ...entries })).catch((e: Error) => {
      if (!e.message.startsWith("NEXT_REDIRECT")) throw e;
      return ok;
    });
    return outcome.error;
  };
  const members = async (slug: string) =>
    (await prisma.productCollection.findMany({ where: { collection: { storeId, slug } }, orderBy: { position: "asc" }, include: { product: true } })).map((m) => m.product.name);

  beforeAll(async () => {
    fx = await createTwoStoreFixture("p3cat");
    storeId = fx.storeA.id;
    session.id = fx.storeA.ownerId;
  });
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  it("nests categories two levels, never three, never in a circle, never under another store's", async () => {
    expect((await addCategory("Women")).error).toBeNull();
    const women = await category("women");
    expect((await addCategory("Kurtas", { parentId: women.id })).error).toBeNull();
    const kurtas = await category("kurtas");
    expect((await addCategory("Short Kurtas", { parentId: kurtas.id })).error).toMatch(/two levels/);
    expect((await addCategory("Women")).error).toMatch(/already exists/);
    expect((await updateCategoryAction(storeId, women.id, ok, form({ name: "Women", parentId: women.id }))).error).toMatch(/two levels/);
    await addCategory("Men");
    const men = await category("men");
    expect((await updateCategoryAction(storeId, women.id, ok, form({ name: "Women", parentId: men.id }))).error).toMatch(/top level/);
    const foreign = await prisma.category.create({ data: { storeId: fx.storeB.id, name: "X", slug: "x" } });
    expect((await addCategory("Y", { parentId: foreign.id })).error).toMatch(/does not exist/);
    expect((await updateCategoryAction(storeId, foreign.id, ok, form({ name: "Mine" }))).error).toMatch(/no longer exists/);
  });

  it("keeps the chosen order and redirects an old address", async () => {
    const [women, men] = [await category("women"), await category("men")];
    await reorderCategoriesAction(storeId, null, [men.id, women.id]);
    const top = await prisma.category.findMany({ where: { storeId, parentId: null }, orderBy: { sortOrder: "asc" } });
    expect(top.map((c) => c.name)).toEqual(["Men", "Women"]);
    await updateCategoryAction(storeId, men.id, ok, form({ name: "Men", slug: "mens-wear" }));
    expect(await prisma.slugRedirect.findFirst({ where: { storeId, entityType: "CATEGORY", oldSlug: "men" } })).toMatchObject({ newSlug: "mens-wear" });
  });

  it("shows a parent with the products below it, and nothing of a hidden category", async () => {
    const kurtas = await category("kurtas");
    const p = await product("InKurtas", { categoryId: kurtas.id });
    const found = async () => (await loadMenuCard(storeId, "x")).flatMap((m) => m.products).filter((x) => x.id === p.id).length;
    expect(await found()).toBe(1);
    await prisma.category.update({ where: { id: kurtas.id }, data: { isVisible: false } });
    await prisma.category.updateMany({ where: { storeId, slug: "women" }, data: { isVisible: false } });
    expect(await found()).toBe(0);
    await prisma.category.updateMany({ where: { storeId }, data: { isVisible: true } });
  });

  it("does not delete a category in use, and moves its products first when told where", async () => {
    const [women, kurtas, men] = [await category("women"), await category("kurtas"), await category("mens-wear")];
    expect((await deleteCategoryAction(storeId, women.id)).error).toMatch(/categories below/);
    expect((await deleteCategoryAction(storeId, kurtas.id)).error).toMatch(/1 products/);
    expect((await deleteCategoryAction(storeId, kurtas.id, "nonsense")).error).toMatch(/another category/);
    expect((await deleteCategoryAction(storeId, kurtas.id, men.id)).error).toBeNull();
    expect(await prisma.product.count({ where: { storeId, categoryId: men.id } })).toBe(1);
    expect((await deleteCategoryAction(storeId, women.id)).error).toBeNull();
  });

  it("an automatic collection gains and loses products as its rules say", async () => {
    await product("Silk", { tags: ["silk"], priceInPaise: 300000 });
    await product("CheapSilk", { tags: ["silk"], priceInPaise: 90000, mrpInPaise: 120000 });
    await product("DraftSilk", { tags: ["silk"], status: "DRAFT", isActive: false });
    await product("Foreign", { tags: ["silk"] }, fx.storeB.id);
    const rule = (field: string, op: string, value: unknown) => ({ field, op, value });

    expect(await addCollection("Silk under", { type: "SMART", sortMode: "PRICE_ASC", rulesJson: { match: "ALL", conditions: [rule("tag", "is", "SILK")] } })).toBeNull();
    expect(await members("silk-under")).toEqual(["CheapSilk", "Silk"]);
    expect(await addCollection("Any", { type: "SMART", rulesJson: { match: "ANY", conditions: [rule("price", "gte", 300000), rule("discounted", "is", true)] } })).toBeNull();
    expect((await members("any")).sort()).toEqual(["CheapSilk", "Silk"]);

    // Saving a product through the form is enough; nobody has to refresh anything.
    const silk = await prisma.product.findFirstOrThrow({ where: { storeId, name: "Silk" } });
    await updateProductAction(storeId, silk.id, ok, form({ name: "Silk", description: "d", priceRupees: "3000", tags: "cotton" })).catch(() => undefined);
    expect(await members("silk-under")).toEqual(["CheapSilk"]);
  });

  it("refuses incomplete rules and a category of another store", async () => {
    const foreign = await prisma.category.findFirstOrThrow({ where: { storeId: fx.storeB.id, slug: "x" } });
    const rules = (condition: unknown) => addCollection("Bad", { type: "SMART", rulesJson: { match: "ALL", conditions: [condition] } });
    expect(await rules({ field: "price", op: "lte", value: null })).toMatch(/Rule 1/);
    expect(await rules({ field: "tag", op: "is", value: "" })).toMatch(/Rule 1/);
    expect(await rules({ field: "storeId", op: "is", value: "x" })).toMatch(/Rule 1/);
    expect(await rules({ field: "category", op: "is", value: foreign.id })).toMatch(/no longer exists/);
    expect(await addCollection("Bad", { type: "SMART" })).toMatch(/at least one rule/);
  });

  it("in stock means a variant that is for sale has pieces", async () => {
    const variant = (title: string, inventory: number, isActive = true) => ({ title, optionName: "Size", optionValue: title, inventory, isActive });
    await product("Has", { tags: ["st"], inventory: 0, variants: { create: [variant("S", 0), variant("M", 1)] } });
    await product("OnlyRemovedHas", { tags: ["st"], inventory: 0, variants: { create: [variant("S", 0), variant("M", 4, false)] } });
    await product("StaleTotal", { tags: ["st"], inventory: 9, variants: { create: [variant("S", 0)] } });
    await product("Untracked", { tags: ["st"], inventory: 0, trackInventory: false });
    await addCollection("Stock", { type: "SMART", rulesJson: { match: "ALL", conditions: [{ field: "tag", op: "is", value: "st" }, { field: "inStock", op: "is", value: true }] } });
    expect((await members("stock")).sort()).toEqual(["Has", "Untracked"]);
  });

  it("each store has new arrivals and best sellers that keep themselves up to date", async () => {
    await prisma.$transaction((tx) => createSystemCollectionsTx(tx, storeId));
    const old = await product("Old", { publishedAt: new Date(Date.now() - 40 * DAY) });
    const hit = await product("Hit", { publishedAt: new Date(Date.now() - 41 * DAY) });
    const cancelled = await product("Cancelled", { publishedAt: new Date(Date.now() - 42 * DAY) });
    const order = (productId: string, quantity: number, status: "CONFIRMED" | "CANCELLED", ago = 1) =>
      prisma.order.create({
        data: {
          storeId, status, orderNumber: `C-${++n}-${Date.now()}`, customerName: "A", customerEmail: "a@example.com", customerPhone: "9800000000",
          shippingAddress: {}, subtotalInPaise: 1, totalInPaise: 1, createdAt: new Date(Date.now() - ago * DAY),
          items: { create: { productId, productNameSnapshot: "P", priceInPaiseSnapshot: 1, quantity } },
        },
      });
    await order(old.id, 1, "CONFIRMED");
    await order(hit.id, 3, "CONFIRMED");
    await order(hit.id, 50, "CONFIRMED", 200);
    await order(cancelled.id, 9, "CANCELLED");
    const before = await prisma.product.findUniqueOrThrow({ where: { id: hit.id } });
    await refreshAllCollections();

    expect(await members("best-sellers")).toEqual(["Hit", "Old"]);
    const after = await prisma.product.findUniqueOrThrow({ where: { id: hit.id } });
    expect(after.salesCount).toBe(3);
    expect(after.updatedAt).toEqual(before.updatedAt);
    const fresh = await members("new-arrivals");
    expect(fresh).toContain("CheapSilk");
    expect(fresh).not.toContain("Old");

    // Pinned products come first and survive a refresh; removing the pin lets the rules decide again.
    const best = await prisma.collection.findFirstOrThrow({ where: { storeId, slug: "best-sellers" } });
    expect((await setCollectionProductsAction(storeId, best.id, [cancelled.id])).error).toBeNull();
    await refreshStoreCollections(storeId);
    expect(await members("best-sellers")).toEqual(["Cancelled", "Hit", "Old"]);
    await setCollectionProductsAction(storeId, best.id, []);
    expect(await members("best-sellers")).toEqual(["Hit", "Old"]);

    expect((await deleteCollectionAction(storeId, best.id)).error).toMatch(/cannot be deleted/);
    const rulesJson = best.rules;
    await updateCollectionAction(storeId, best.id, ok, form({ name: "Loved", slug: "loved", type: "SMART", sortMode: "BEST_SELLING", rulesJson }));
    expect(await prisma.collection.findUniqueOrThrow({ where: { id: best.id } })).toMatchObject({ name: "Loved", slug: "best-sellers", isSystem: true });
  });

  it("keeps the order of a hand-picked collection and refuses products of another store", async () => {
    expect(await addCollection("Picks", {})).toBeNull();
    const picks = await prisma.collection.findFirstOrThrow({ where: { storeId, slug: "picks" } });
    const [a, b, c] = [await product("A"), await product("B"), await product("C")];
    await setCollectionProductsAction(storeId, picks.id, [c.id, a.id, b.id]);
    await refreshStoreCollections(storeId);
    expect(await members("picks")).toEqual(["C", "A", "B"]);
    const foreign = await prisma.product.findFirstOrThrow({ where: { storeId: fx.storeB.id } });
    expect((await setCollectionProductsAction(storeId, picks.id, [foreign.id])).error).toMatch(/no longer exists/);
    expect(await members("picks")).toEqual(["C", "A", "B"]);
    expect((await deleteCollectionAction(storeId, picks.id)).error).toBeNull();
  });

  it("the migration converts old rules and gives existing stores their system collections", async () => {
    const old = await prisma.collection.create({ data: { storeId: fx.storeB.id, name: "Old", slug: "old", type: "SMART", rules: { maxPriceInPaise: 99900, inStockOnly: true } } });
    const mine = await prisma.collection.create({ data: { storeId: fx.storeB.id, name: "My new", slug: "new-arrivals", type: "MANUAL" } });
    const sql = readFileSync("prisma/migrations/20261229190000_phase3_collections/migration.sql", "utf8").replace(/^--.*$/gm, "");
    for (const statement of sql.split(/;\s*$/m).filter((s) => s.trim())) await prisma.$executeRawUnsafe(statement);
    expect((await prisma.collection.findUniqueOrThrow({ where: { id: old.id } })).rules).toEqual({
      match: "ALL",
      conditions: [{ field: "price", op: "lte", value: 99900 }, { field: "inStock", op: "is", value: true }],
    });
    expect(await prisma.collection.findUniqueOrThrow({ where: { id: mine.id } })).toMatchObject({ type: "MANUAL", isSystem: true, name: "My new" });
    expect(await prisma.collection.count({ where: { storeId: fx.storeB.id, isSystem: true } })).toBe(2);
  });

  it("size charts can be a table or a picture, changed and deleted", async () => {
    const chart = { name: "Kurtas", headers: "Size, Bust", rows: "S, 36\nM, 38, 40" };
    expect((await createSizeChartAction(storeId, ok, form(chart))).error).toMatch(/Row 2 has 3 values/);
    expect((await createSizeChartAction(storeId, ok, form({ ...chart, rows: "S, 36" }))).error).toBeNull();
    const saved = await prisma.sizeChart.findFirstOrThrow({ where: { storeId } });
    const picture = await prisma.mediaAsset.create({ data: { storeId, url: "https://a.example/c.webp" } });
    expect((await updateSizeChartAction(storeId, saved.id, ok, form({ name: "Kurtas", imageMediaId: picture.id, notes: "Measure loosely" }))).error).toBeNull();
    const p = await product("Charted", { sizeChartId: saved.id });
    await deleteSizeChartAction(storeId, saved.id);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).sizeChartId).toBeNull();
  });
});
