import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 3: AC-CAT-01, AC-VAR-02, AC-VAR-03, AC-MED-01, AC-MED-02. */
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

import { POST as upload } from "@/app/api/uploads/route";
import { loadProductPage } from "@/lib/catalog/product-page";
import { photosFor } from "@/lib/catalog/variant-picker";
import { deleteMediaAssetAction, updateMediaAssetAction } from "@/lib/actions/media-actions";
import { saveStoreOptionPresetAction } from "@/lib/actions/option-preset-actions";
import {
  bulkUpdateProductsAction,
  createProductAction,
  deleteProductAction,
  duplicateProductAction,
  restoreProductAction,
  updateProductAction,
} from "@/lib/actions/product-actions";

const COLOURS = ["Red", "Blue", "Green", "Black"];
const SIZES = ["XS", "S", "M", "L", "XL", "XXL"];

function form(entries: Record<string, unknown>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ description: "Soft", priceRupees: "999", ...entries })) {
    fd.set(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  return fd;
}

describe("Phase 3: saving products and the photo library", () => {
  let fx: TwoStoreFixture;
  let storeId: string;
  let png: Buffer;

  /** Returns the error text, or null when the save went through. */
  const run = (work: Promise<{ error: string | null }>) =>
    work.then((r) => r.error).catch((e: Error) => {
      if (e.message.startsWith("NEXT_REDIRECT")) return null;
      throw e;
    });
  const create = (entries: Record<string, unknown>) => run(createProductAction(storeId, { error: null }, form(entries)));
  const update = (id: string, entries: Record<string, unknown>) => run(updateProductAction(storeId, id, { error: null }, form(entries)));
  const bySlug = (slug: string) =>
    prisma.product.findFirstOrThrow({
      where: { storeId, slug },
      include: {
        variants: { orderBy: { sortOrder: "asc" } },
        options: { orderBy: { position: "asc" }, include: { values: { orderBy: { position: "asc" } } } },
        media: { orderBy: { position: "asc" }, include: { optionValue: true, shownFor: true } },
      },
    });
  async function send(file: Buffer, name = "a.png", toStore = storeId, folder = "products") {
    const body = new FormData();
    body.set("storeId", toStore);
    body.set("folder", folder);
    body.set("file", new File([new Uint8Array(file)], name, { type: "image/png" }));
    const res = await upload(new Request("http://app.test/api/uploads", { method: "POST", body }));
    return { status: res.status, body: (await res.json()) as { mediaId: string; url: string; width: number; error?: string } };
  }

  beforeAll(async () => {
    fx = await createTwoStoreFixture("p3media");
    storeId = fx.storeA.id;
    session.id = fx.storeA.ownerId;
    const growth = await prisma.plan.findUniqueOrThrow({ where: { key: "growth" } });
    await prisma.subscription.create({ data: { storeId, planId: growth.id, status: "ACTIVE" } });
    png = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#7a1f3d" } }).png().toBuffer();
  });
  afterAll(async () => {
    await rm(path.join(process.cwd(), "public", "uploads", "stores", storeId), { recursive: true, force: true });
    await prisma.subscription.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  it("4 colours and 6 sizes keep their variant and option ids after editing", async () => {
    const options = [
      { name: "Color", values: COLOURS.map((value, i) => ({ value, swatchHex: `#00000${i}` })) },
      { name: "Size", values: SIZES },
    ];
    const rows = COLOURS.flatMap((Color) => SIZES.map((Size) => ({ optionValues: { Color, Size }, priceRupees: 999, inventory: 3, sku: `${Color}-${Size}` })));
    expect(await create({ name: "Matrix Kurta", optionsJson: options, variantsJson: rows })).toBeNull();
    const before = await bySlug("matrix-kurta");
    expect(before.variants).toHaveLength(24);

    // New order of options, new prices, one colour off sale, one size gone, one colour new.
    const next = before.variants
      .filter((v) => !v.title.endsWith("XXL"))
      .map((v) => ({ id: v.id, optionValues: v.optionValues, priceRupees: 1099, inventory: 77, isActive: !v.title.startsWith("Blue") }))
      .concat([{ id: undefined as never, optionValues: { Color: "Pink", Size: "M" }, priceRupees: 1099, inventory: 5, isActive: true }]);
    expect(
      await update(before.id, {
        name: "Matrix Kurta",
        optionsJson: [{ name: "Size", values: SIZES.slice(0, 5) }, { name: "Color", values: [...options[0].values.reverse(), { value: "Pink" }] }],
        variantsJson: next,
      })
    ).toBeNull();
    const after = await bySlug("matrix-kurta");
    const idOf = (list: typeof before.variants, c: string, s: string) =>
      list.find((v) => (v.optionValues as Record<string, string>).Color === c && (v.optionValues as Record<string, string>).Size === s)!;
    for (const c of COLOURS) for (const s of SIZES) expect(idOf(after.variants, c, s).id).toBe(idOf(before.variants, c, s).id);
    expect(idOf(after.variants, "Red", "M")).toMatchObject({ title: "M / Red", priceInPaise: 109900, inventory: 3, isActive: true });
    expect(idOf(after.variants, "Blue", "M").isActive).toBe(false);
    expect(idOf(after.variants, "Red", "XXL").isActive).toBe(false);
    expect(after.options.map((o) => o.name)).toEqual(["Size", "Color"]);
    const redId = (p: typeof before) => p.options.flatMap((o) => o.values).find((v) => v.value === "Red")!;
    expect(redId(after)).toMatchObject({ id: redId(before).id, swatchHex: "#000000" });

    const pink = idOf(after.variants, "Pink", "M");
    const opening = await prisma.stockMovement.findMany({ where: { variantId: pink.id } });
    expect(opening.map((m) => [m.delta, m.reason])).toEqual([[5, "INITIAL"]]);
  });

  it("two variants can swap names, and one that a shopper is paying for cannot be removed", async () => {
    await create({ name: "Swap", variantsJson: [{ optionValues: { Size: "S" }, inventory: 1 }, { optionValues: { Size: "M" }, inventory: 2 }] });
    const p = await bySlug("swap");
    const [s, m] = p.variants;
    expect(await update(p.id, { name: "Swap", variantsJson: [{ id: s.id, optionValues: { Size: "M" } }, { id: m.id, optionValues: { Size: "S" } }] })).toBeNull();
    expect((await bySlug("swap")).variants.map((v) => [v.id, v.title])).toEqual([[s.id, "M"], [m.id, "S"]]);

    const hold = await prisma.stockReservation.create({
      data: { storeId, orderId: "o", productId: p.id, variantId: s.id, quantity: 1, expiresAt: new Date(Date.now() + 60_000) },
    });
    const without = { name: "Renamed", variantsJson: [{ id: m.id, optionValues: { Size: "S" } }] };
    expect(await update(p.id, without)).toMatch(/paying for "M"/);
    expect((await bySlug("swap")).name).toBe("Swap");
    await prisma.stockReservation.update({ where: { id: hold.id }, data: { expiresAt: new Date(0) } });
    expect(await update(p.id, without)).toBeNull();
  });

  it("refuses the second of two people who edit the same product, but not after a mere sale", async () => {
    await create({ name: "Shared", inventory: "5" });
    const opened = await bySlug("shared");
    const expectedUpdatedAt = opened.updatedAt.toISOString();
    await prisma.$transaction(async (tx) => {
      const { moveStockTx } = await import("@/lib/inventory");
      await moveStockTx(tx, { storeId, productId: opened.id, delta: -1, reason: "ORDER_COMMITTED" });
    });
    expect(await update(opened.id, { name: "First", expectedUpdatedAt })).toBeNull();
    expect(await update(opened.id, { name: "Second", expectedUpdatedAt })).toMatch(/was changed by .+ on /);
    expect(await bySlug("shared")).toMatchObject({ name: "First", inventory: 4 });
  });

  it("stores an upload in several sizes, and refuses a renamed file and another store", async () => {
    const ok = await send(png);
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ width: 900 });
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: ok.body.mediaId } });
    for (const w of [320, 480, 768, 1080]) {
      expect(existsSync(path.join(process.cwd(), "public", "uploads", asset.storageKey, `${w}.webp`))).toBe(true);
    }
    expect((await send(Buffer.from("<html><script>alert(1)</script></html>"), "photo.png")).status).toBe(400);
    expect((await send(png, "a.png", fx.storeB.id)).status).toBe(403);
    expect((await send(png, "a.png", storeId, "../x")).status).toBe(400);
  });

  it("keeps photo order, descriptions and colour, and says where a photo is used before deleting", async () => {
    const [front, red] = [(await send(png)).body, (await send(png)).body];
    const variantsJson = [{ optionValues: { Color: "Red" }, inventory: 1 }];
    const mediaJson = [
      { mediaId: red.mediaId, alt: "Red kurta", optionName: "color", optionValue: "red" },
      { mediaId: front.mediaId },
    ];
    expect(await create({ name: "Photo Kurta", variantsJson, mediaJson })).toBeNull();
    const p = await bySlug("photo-kurta");
    expect(p.images).toEqual([red.url, front.url]);
    expect(p.imageAlts).toEqual({ [red.url]: "Red kurta", [front.url]: "" });
    expect(p.media.map((m) => m.optionValue?.value)).toEqual(["Red", undefined]);

    // The library description fills in where the product has none of its own.
    expect(await updateMediaAssetAction(storeId, front.mediaId, "Front")).toEqual({ ok: true });
    expect(await updateMediaAssetAction(storeId, red.mediaId, "Library text")).toEqual({ ok: true });
    expect((await bySlug("photo-kurta")).imageAlts).toEqual({ [red.url]: "Red kurta", [front.url]: "Front" });

    const refused = await deleteMediaAssetAction(storeId, front.mediaId);
    expect(refused).toMatchObject({ ok: false, usedIn: [{ label: 'Product "Photo Kurta"' }] });
    await prisma.store.update({ where: { id: storeId }, data: { draftTheme: { logoUrl: red.url } } });
    expect(await update(p.id, { name: "Photo Kurta", variantsJson, mediaJson: [] })).toBeNull();
    expect(await deleteMediaAssetAction(storeId, red.mediaId)).toMatchObject({ ok: false, usedIn: [{ label: "Store design" }] });

    const { storageKey } = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: front.mediaId } });
    expect(await deleteMediaAssetAction(storeId, front.mediaId)).toEqual({ ok: true });
    expect(existsSync(path.join(process.cwd(), "public", "uploads", storageKey))).toBe(false);
  });

  it("ties photos to a colour, a type or both, and a new name or a removed value leaves nothing behind (ADR-045)", async () => {
    const photos = await Promise.all([1, 2, 3, 4].map(async () => (await send(png)).body.mediaId));
    const names = (values: Record<string, string>[]) => photos.map((mediaId, i) => ({ mediaId, shownFor: values[i] }));
    const rows = (colours: string[]) => ["Feeding", "Non-Feeding"].flatMap((Type) => colours.map((Colour) => ({ optionValues: { Type, Colour }, inventory: 2 })));
    expect(await create({
      name: "Mapped Kurti", variantsJson: rows(["Red", "Blue"]),
      optionsJson: [{ name: "Type", values: ["Feeding", "Non-Feeding"] }, { name: "Colour", values: [{ value: "Red", swatchHex: "#722F37" }, { value: "Blue", swatchHex: null }] }],
      mediaJson: names([{ Type: "Feeding", Colour: "Red" }, { type: "non-feeding", colour: "red" }, { Colour: "Blue" }, {}]),
    })).toBeNull();
    const load = async () => {
      const page = (await loadProductPage(storeId, "mapped-kurti", 0))!;
      const shown = (selection: Record<string, string>) => photosFor(page.photos, selection).map((p) => photos.indexOf(page.product.media.find((m) => m.id === p.id)!.mediaId));
      return { page, shown };
    };
    const first = await load();
    expect([first.shown({ Type: "Feeding", Colour: "Red" }), first.shown({ Type: "Non-Feeding", Colour: "Red" }), first.shown({ Type: "Feeding", Colour: "Blue" })]).toEqual([[0], [1], [2]]);
    expect(first.page.purchase.options.find((o) => o.name === "Colour")!.values[0]).toEqual({ value: "Red", hex: "#722f37" });

    // "Red" becomes "Wine Red" and "Colour" becomes "Shade"; photos and variants stay tied.
    const before = await bySlug("mapped-kurti");
    const ids = (p: typeof before) => p.options.map((o) => ({ id: o.id, name: o.name, values: o.values.map((v) => ({ id: v.id, value: v.value, swatchHex: v.swatchHex })) }));
    const [type, colour] = ids(before);
    const red = colour.values[0].id;
    const renamed = { ...colour, name: "Shade", values: [{ ...colour.values[0], value: "Blue" }, { ...colour.values[1], value: "Wine Red" }] }; // swapped names are the hard case
    const newName = (c: string) => (c === "Red" ? "Blue" : "Wine Red");
    const variantsJson = before.variants.map((v) => {
      const { Type, Colour } = v.optionValues as Record<string, string>;
      return { id: v.id, optionValues: { Type, Shade: newName(Colour) } };
    });
    expect(await update(before.id, { name: "Mapped Kurti", optionsJson: [type, renamed], variantsJson, mediaJson: names([{ Type: "Feeding", Shade: "Blue" }, { Type: "Non-Feeding", Shade: "Blue" }, { Shade: "Wine Red" }, {}]) })).toBeNull();
    const after = await bySlug("mapped-kurti");
    expect(after.options[1].values.find((v) => v.value === "Blue")!.id).toBe(red);
    expect(after.variants.map((v) => v.id).sort()).toEqual(before.variants.map((v) => v.id).sort());
    const second = await load();
    expect([second.shown({ Type: "Feeding", Shade: "Blue" }), second.shown({ Type: "Feeding", Shade: "Wine Red" })]).toEqual([[0], [2]]);

    // A copy has its own links.
    expect(await run(duplicateProductAction(storeId, before.id) as Promise<{ error: string | null }>)).toBeNull();
    const links = (productId: string) => prisma.productMediaOption.findMany({ where: { productMedia: { productId } }, include: { optionValue: { include: { option: true } } } });
    const copy = await prisma.product.findFirstOrThrow({ where: { storeId, slug: { startsWith: "mapped-kurti-copy" } } });
    expect((await links(copy.id)).map((l) => l.optionValue.option.productId)).toEqual(Array(5).fill(copy.id));

    // "Blue" (once red) goes. Its photos must not turn into photos of everything that is "Feeding", and the form need not send photos.
    const left = { ...renamed, values: [renamed.values[1]] };
    expect(await update(before.id, { name: "Mapped Kurti", optionsJson: [type, left], variantsJson: variantsJson.filter((v) => v.optionValues.Shade === "Wine Red") })).toBeNull();
    expect((await links(before.id)).map((l) => l.optionValue.value)).toEqual(["Wine Red"]);
    expect(await links(copy.id)).toHaveLength(5);

    // Ids of another product in the form change nothing there.
    await create({ name: "Other Kurti", optionsJson: [{ id: type.id, name: "Type", values: [{ id: type.values[0].id, value: "Stolen" }] }], variantsJson: [{ optionValues: { Type: "Stolen" } }] });
    expect(await prisma.productOptionValue.findUniqueOrThrow({ where: { id: type.values[0].id } })).toMatchObject({ value: "Feeding", optionId: type.id });
  });

  it("does not let one store use, rename or delete a photo of another", async () => {
    const foreign = await prisma.mediaAsset.create({ data: { storeId: fx.storeB.id, url: "https://b.example/x.webp" } });
    expect(await create({ name: "Thief", mediaJson: [{ mediaId: foreign.id }] })).toMatch(/no longer exists/);
    expect(await prisma.product.count({ where: { storeId, name: "Thief" } })).toBe(0);
    expect(await updateMediaAssetAction(storeId, foreign.id, "x")).toMatchObject({ ok: false });
    expect(await deleteMediaAssetAction(storeId, foreign.id)).toMatchObject({ ok: false });
  });

  it("gives the web address back after deletion, and old addresses lead to the newest one", async () => {
    await create({ name: "Phoenix" });
    const first = await bySlug("phoenix");
    await deleteProductAction(storeId, first.id);
    expect(await create({ name: "Phoenix" })).toBeNull();
    const second = await bySlug("phoenix");
    expect(second.id).not.toBe(first.id);

    for (const slug of ["phoenix-2", "phoenix-3"]) await update(second.id, { name: "Phoenix", slug });
    const redirects = () => prisma.slugRedirect.findMany({ where: { storeId, oldSlug: { startsWith: "phoenix" } }, orderBy: { oldSlug: "asc" } });
    expect((await redirects()).map((r) => [r.oldSlug, r.newSlug])).toEqual([["phoenix", "phoenix-3"], ["phoenix-2", "phoenix-3"]]);
    await update(second.id, { name: "Phoenix", slug: "phoenix" });
    expect((await redirects()).map((r) => [r.oldSlug, r.newSlug])).toEqual([["phoenix-2", "phoenix"], ["phoenix-3", "phoenix"]]);
  });

  it("keeps drafts hidden and dates the first publication once", async () => {
    await create({ name: "Later", status: "DRAFT" });
    const draft = await bySlug("later");
    expect(draft).toMatchObject({ status: "DRAFT", isActive: false, publishedAt: null });
    await update(draft.id, { name: "Later", status: "ACTIVE" });
    const { publishedAt } = await bySlug("later");
    expect(publishedAt).not.toBeNull();
    await update(draft.id, { name: "Later", status: "ARCHIVED" });
    await update(draft.id, { name: "Later", status: "ACTIVE" });
    expect(await bySlug("later")).toMatchObject({ isActive: true, publishedAt });
  });

  it("duplicates as a draft without stock and codes, and restores a deleted product", async () => {
    const photo = (await send(png)).body;
    await create({
      name: "Original", sku: "ORG", inventory: "0", mediaJson: [{ mediaId: photo.mediaId, alt: "Side", optionName: "Color", optionValue: "Red" }],
      optionsJson: [{ name: "Color", values: [{ value: "Red", swatchHex: "#ff0000" }] }], variantsJson: [{ optionValues: { Color: "Red" }, inventory: 4, sku: "ORG-R" }],
    });
    const source = await bySlug("original");
    await expect(duplicateProductAction(storeId, source.id)).rejects.toThrow("NEXT_REDIRECT");
    await expect(duplicateProductAction(storeId, source.id)).rejects.toThrow("NEXT_REDIRECT");
    const copy = await bySlug("original-copy");
    expect(await bySlug("original-copy-2")).toBeTruthy();
    expect(copy).toMatchObject({ name: "Original (copy)", status: "DRAFT", isActive: false, publishedAt: null, sku: null, images: source.images });
    expect(copy.variants).toMatchObject([{ title: "Red", inventory: 0, sku: null }]);
    expect(copy.media[0].optionValue).toMatchObject({ value: "Red", swatchHex: "#ff0000" });
    expect(copy.media[0].optionValueId).not.toBe(source.media[0].optionValueId);

    await deleteProductAction(storeId, source.id);
    expect(await restoreProductAction(storeId, source.id)).toEqual({ error: null });
    expect(await bySlug("original")).toMatchObject({ id: source.id, deletedAt: null, status: "DRAFT" });
    expect((await restoreProductAction(storeId, source.id)).error).toMatch(/already restored/);
  });

  it("changes many products at once, but never those of another store", async () => {
    await create({ name: "Bulk A", status: "DRAFT" });
    await create({ name: "Bulk B", status: "DRAFT", tags: "sale" });
    const [a, b] = [await bySlug("bulk-a"), await bySlug("bulk-b")];
    const foreign = await prisma.product.create({ data: { storeId: fx.storeB.id, name: "F", slug: "f", description: "d", priceInPaise: 1, status: "DRAFT", isActive: false } });
    const productIds = [a.id, b.id, foreign.id];
    expect(await bulkUpdateProductsAction(storeId, { productIds, change: { kind: "status", value: "ACTIVE" } })).toEqual({ error: null, changed: 2 });
    expect(await bySlug("bulk-a")).toMatchObject({ isActive: true, publishedAt: expect.any(Date) });
    expect(await prisma.product.findUniqueOrThrow({ where: { id: foreign.id } })).toMatchObject({ status: "DRAFT" });
    expect(await bulkUpdateProductsAction(storeId, { productIds, change: { kind: "tag", value: " Sale " } })).toEqual({ error: null, changed: 1 });
    expect((await bySlug("bulk-b")).tags).toEqual(["sale"]);
    const category = await prisma.category.create({ data: { storeId: fx.storeB.id, name: "B", slug: "b" } });
    expect((await bulkUpdateProductsAction(storeId, { productIds, change: { kind: "category", value: category.id } })).error).toMatch(/no longer exists/);
  });

  it("saves reusable option lists for one store only", async () => {
    const input = { name: "Our colours", values: [{ value: "Maroon", swatchHex: "#7a1f3d" }] };
    expect(await saveStoreOptionPresetAction(storeId, input)).toMatchObject({ ok: true });
    expect(await saveStoreOptionPresetAction(storeId, { ...input, values: [] })).toMatchObject({ ok: false });
    await expect(saveStoreOptionPresetAction(fx.storeB.id, input)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(await prisma.storeOptionPreset.count({ where: { storeId } })).toBe(1);
  });
});
