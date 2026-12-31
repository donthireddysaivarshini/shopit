import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { toIndiaInput } from "@/lib/catalog/launch";
import { addSpecSetTx, FIRST_SPEC_SET } from "@/lib/catalog/spec-sets";
import { refreshStoreCollections } from "@/lib/catalog/collections";
import { readProductForm } from "@/lib/catalog/product-input";
import { createProduct } from "@/lib/catalog/product-service";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/store-resolution";
import { setFirstDesign } from "@/lib/themes/store-themes";
import type { ThemeDocument } from "@/templates/core/define";
import { getManifest } from "@/templates/registry";
import { DESIGNS, demoWords } from "./designs";
import { ALL_KITS, starterKitFor, type StarterKit, type StarterProduct } from "./kits";
import { STARTER_PHOTOS, starterPhotoUrl, type StarterPhoto } from "./photos";

/** Photos of the starter content as records of this store; the files themselves are shared. */
async function addPhotos(storeId: string, wanted: { name: StarterPhoto; alt: string; folder: string }[]): Promise<Map<StarterPhoto, string>> {
  const urls = new Map(wanted.map((w) => [starterPhotoUrl(w.name), w]));
  const known = new Set((await prisma.mediaAsset.findMany({ where: { storeId, url: { in: [...urls.keys()] } }, select: { url: true } })).map((a) => a.url));
  await prisma.mediaAsset.createMany({
    data: [...urls].filter(([url]) => !known.has(url)).map(([url, { name, alt, folder }]) => ({ storeId, url, alt, folder, ...STARTER_PHOTOS[name] })),
  });
  const rows = await prisma.mediaAsset.findMany({ where: { storeId, url: { in: [...urls.keys()] } }, select: { id: true, url: true } });
  return new Map(rows.map((r) => [urls.get(r.url)!.name, r.id]));
}

const photosOf = (p: StarterProduct) => (p.colours ? p.colours.map((c) => c.photo) : p.photos);

/** The same form the dashboard sends, so samples pass the same checks as real products. */
function productForm(p: StarterProduct, ids: { fresh: boolean; groups: string[]; category?: string; sizeChart?: string; collections: string[]; photo: (name: StarterPhoto) => string }): FormData {
  const colours = p.colours?.map((c) => c.name) ?? [null];
  const sizes = p.sizes ?? [null];
  const rows = colours.flatMap((Colour) =>
    sizes.map((Size, i) => ({
      optionValues: { ...(Colour ? { Colour } : {}), ...(Size ? { Size } : {}) },
      priceRupees: p.price,
      mrpRupees: p.mrp ?? null,
      inventory: p.soldOut?.includes([Colour, Size].filter(Boolean).join("/")) ? 0 : 8 + i * 2,
    }))
  );
  if (p.priced) {
    const { name, values } = p.priced;
    rows.splice(0, rows.length, ...values.map(([value, price], i) => ({ optionValues: { [name]: value } as Record<string, string>, priceRupees: price, mrpRupees: p.mrp ? p.mrp + price - p.price : null, inventory: ids.fresh ? 0 : 8 + i * 2 })));
  }
  const options = [
    ...(p.priced ? [{ name: p.priced.name, values: p.priced.values.map(([value]) => value) }] : []),
    ...(p.colours ? [{ name: "Colour", values: p.colours.map((c) => ({ value: c.name, swatchHex: c.hex })) }] : []),
    ...(p.sizes ? [{ name: "Size", values: p.sizes }] : []),
  ];
  const media = p.colours ? p.colours.map((c) => ({ mediaId: ids.photo(c.photo), optionName: "Colour", optionValue: c.name })) : p.photos.map((name) => ({ mediaId: ids.photo(name) }));
  const form = new FormData();
  const values: Record<string, string> = {
    name: p.name, description: p.description, shortDescription: p.short, priceRupees: String(p.price), mrpRupees: String(p.mrp ?? ""), inventory: options.length > 0 ? "0" : "12", status: "ACTIVE",
    trackInventory: ids.fresh ? "off" : "on", brand: p.brand ?? "", modifierGroupIdsJson: JSON.stringify(ids.groups),
    ...(p.launchInDays ? { launchAt: `${toIndiaInput(new Date(Date.now() + p.launchInDays * 86_400_000)).slice(0, 10)}T18:00` } : {}),
    ...(p.serving ? { servingFrom: p.serving.from, servingTo: p.serving.to } : {}),
    countryOfOrigin: "India", tags: p.tags ?? "", categoryId: ids.category ?? "", sizeChartId: p.sizes && ids.sizeChart ? ids.sizeChart : "", mediaJson: JSON.stringify(media),
    optionsJson: JSON.stringify(options), variantsJson: JSON.stringify(options.length > 0 ? rows : []), collectionIdsJson: JSON.stringify(ids.collections),
  };
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  for (const day of p.serving?.days ?? []) form.append("servingDays", String(day));
  return form;
}

/** Choice groups of the kit; one the store has under the same name is used as it is. */
async function addChoices(storeId: string, kit: StarterKit): Promise<Map<string, string>> {
  const known = await prisma.modifierGroup.findMany({ where: { storeId }, select: { id: true, name: true } });
  const ids = new Map(known.map((g) => [g.name, g.id]));
  for (const [i, group] of (kit.choices ?? []).entries()) {
    if (ids.has(group.name)) continue;
    const created = await prisma.modifierGroup.create({
      data: {
        storeId, name: group.name, minChoices: group.min, maxChoices: group.max, sortOrder: known.length + i,
        options: { create: group.options.map(([name, price, isDefault], sortOrder) => ({ id: randomBytes(6).toString("hex"), name, priceInPaise: price * 100, isDefault: isDefault === true, sortOrder })) },
      },
    });
    ids.set(group.name, created.id);
  }
  return ids;
}

/** Categories and sample products. What the store already has under the same address stays as it is. */
export async function addSampleCatalogue(storeId: string, userId: string, templateKey: string): Promise<number> {
  const kit = starterKitFor(templateKey);
  const photos = await addPhotos(storeId, [
    ...kit.products.flatMap((p) => photosOf(p).map((name) => ({ name, alt: p.name, folder: "products" }))),
    ...kit.categories.map((c) => ({ name: c.photo, alt: c.name, folder: "general" })),
  ]);
  await prisma.category.createMany({
    data: kit.categories.map((c, sortOrder) => ({ storeId, name: c.name, slug: c.slug, description: c.description, imageMediaId: photos.get(c.photo), sortOrder })),
    skipDuplicates: true,
  });
  const chart = kit.sizeChart && kit.products.some((p) => p.sizes)
    ? ((await prisma.sizeChart.findFirst({ where: { storeId, name: kit.sizeChart.name }, select: { id: true } })) ?? (await prisma.sizeChart.create({ data: { storeId, ...kit.sizeChart }, select: { id: true } })))
    : null;
  const groups = await addChoices(storeId, kit);
  await prisma.$transaction(async (tx) => {
    const first = Object.keys(FIRST_SPEC_SET).find((key) => starterKitFor(key) === kit);
    if (first) await addSpecSetTx(tx, storeId, FIRST_SPEC_SET[first], null);
    const own = await tx.category.findMany({ where: { storeId }, select: { id: true, slug: true } });
    for (const { set, category } of kit.specSets ?? []) {
      const found = own.find((c) => c.slug === category);
      if (found) await addSpecSetTx(tx, storeId, set, found.id);
    }
  });
  const [categories, bestSellers, fields] = await Promise.all([
    prisma.category.findMany({ where: { storeId }, select: { id: true, slug: true } }),
    prisma.collection.findFirst({ where: { storeId, slug: "best-sellers" }, select: { id: true } }),
    prisma.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT" }, select: { key: true } }),
  ]);
  const taken = new Set((await prisma.product.findMany({ where: { storeId }, select: { slug: true } })).map((p) => p.slug));

  let added = 0;
  // Last one first: lists show the newest product first, so the kit appears in its own order.
  for (const p of [...kit.products].reverse()) {
    if (taken.has(slugify(p.name))) continue;
    const { input, error } = readProductForm(
      productForm(p, {
        fresh: kit.fresh === true,
        groups: (p.choices ?? []).flatMap((name) => groups.get(name) ?? []),
        category: categories.find((c) => c.slug === p.category)?.id,
        // The chart has women's sizes, not bangle sizes.
        sizeChart: p.sizes?.includes("M") ? chart?.id : undefined,
        collections: p.bestSeller && bestSellers ? [bestSellers.id] : [],
        photo: (name) => photos.get(name)!,
      })
    );
    if (error !== null) throw new Error(`Starter product "${p.name}": ${error}`);
    const details = Object.fromEntries(Object.entries({ fabric: p.fabric, care_instructions: p.care, ...p.specs }).filter(([key, value]) => value && fields.some((f) => f.key === key))) as Record<string, string | number | boolean>;
    await createProduct(storeId, userId, input, details, async (tx, id) => void (await tx.product.update({ where: { id }, data: { isSample: true } })));
    added++;
  }
  await refreshStoreCollections(storeId);
  await prisma.storeProfile.upsert({ where: { storeId }, create: { storeId, sampleProductsLoaded: true }, update: { sampleProductsLoaded: true } });
  return added;
}

/** Menus of a new store; a menu the merchant already filled is left alone. */
async function fillMenus(storeId: string, kit: StarterKit): Promise<void> {
  const [menus, categories, collections] = await Promise.all([
    prisma.menu.findMany({ where: { storeId, items: { none: {} } }, select: { id: true, handle: true } }),
    prisma.category.findMany({ where: { storeId, slug: { in: kit.categories.map((c) => c.slug) } }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    prisma.collection.findMany({ where: { storeId, slug: { in: ["new-arrivals", "best-sellers"] } }, select: { id: true, slug: true } }),
  ]);
  const collection = (slug: string, label: string) => collections.filter((c) => c.slug === slug).map((c) => ({ label, linkKind: "COLLECTION", linkRefId: c.id }));
  const items: Record<string, { label: string; linkKind: string; linkRefId?: string }[]> = {
    "main-menu": [...collection("new-arrivals", "New in"), ...categories.map((c) => ({ label: c.name, linkKind: "CATEGORY", linkRefId: c.id }))],
    "footer-menu": [{ label: "All products", linkKind: "ALL_PRODUCTS" }, ...collection("best-sellers", "Best sellers"), { label: "Contact us", linkKind: "CONTACT" }],
  };
  await prisma.menuItem.createMany({ data: menus.flatMap((m) => (items[m.handle] ?? []).map((item, sortOrder) => ({ ...item, storeId, menuId: m.id, sortOrder }))) });
}

async function drawDesign(storeId: string, templateKey: string, document: ThemeDocument, demo: boolean): Promise<void> {
  const design = DESIGNS[templateKey];
  const [photos, categories, products] = await Promise.all([
    addPhotos(storeId, design.photos.map((name) => ({ name, alt: "", folder: "theme" }))),
    prisma.category.findMany({ where: { storeId }, select: { id: true, slug: true } }),
    prisma.product.findMany({ where: { storeId, deletedAt: null }, select: { id: true, name: true } }),
  ]);
  design.draw(document, {
    image: (name, alt) => ({ mediaId: photos.get(name)!, alt }),
    category: (slug) => { const found = categories.find((c) => c.slug === slug); return found ? { kind: "category", id: found.id } : null; },
    product: (name) => products.find((p) => p.name === name)?.id ?? "",
  });
  if (demo) demoWords(templateKey, document);
}

/** A kitchen starts with hours and delivery switched on; what the merchant set already stays. */
async function openKitchen(storeId: string, demo: boolean): Promise<void> {
  const { settings } = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { settings: true } });
  const current = (settings ?? {}) as Record<string, unknown>;
  if (current.ordering) return;
  const day = demo ? { from: "07:00", to: "23:45" } : { from: "11:00", to: "22:00" };
  await prisma.store.update({ where: { id: storeId }, data: { settings: { ...current, ordering: { mode: "FRESH", delivery: true, pickup: demo, prepMinutes: 30, daysAhead: 1, hours: Array.from({ length: 7 }, () => [day]) } } } });
}

/** Everything a new store starts with. Safe to run again: it never replaces what is already there. */
export async function installStarterKit(input: { storeId: string; userId: string; templateKey: string; demo?: boolean }): Promise<void> {
  const { storeId, userId, templateKey, demo = false } = input;
  const kit = starterKitFor(templateKey);
  await addSampleCatalogue(storeId, userId, templateKey);
  await fillMenus(storeId, kit);
  if (kit.fresh) await openKitchen(storeId, demo);

  const manifest = getManifest(templateKey);
  if (!manifest) return;
  const document = manifest.preset();
  await drawDesign(storeId, templateKey, document, demo);
  await setFirstDesign(storeId, templateKey, document);
}

/** Takes the samples away, and the starter categories nobody used. Ordered samples stay in the records. */
export async function removeSamples(storeId: string): Promise<number> {
  const samples = await prisma.product.findMany({ where: { storeId, isSample: true, deletedAt: null }, select: { id: true, _count: { select: { orderItems: true } } } });
  const ordered = samples.filter((p) => p._count.orderItems > 0).map((p) => p.id);
  const gone = samples.filter((p) => p._count.orderItems === 0).map((p) => p.id);
  const kitCategories: Prisma.CategoryWhereInput[] = ALL_KITS.flatMap((kit) => kit.categories.map(({ slug, name, description }) => ({ slug, name, description })));
  await prisma.$transaction(async (tx) => {
    await tx.product.updateMany({ where: { storeId, id: { in: ordered } }, data: { isActive: false, status: "ARCHIVED", deletedAt: new Date() } });
    await tx.product.deleteMany({ where: { storeId, id: { in: gone } } });
    const unused = await tx.category.findMany({ where: { storeId, OR: kitCategories, products: { none: { deletedAt: null } }, children: { none: {} } }, select: { id: true } });
    const ids = unused.map((c) => c.id);
    await tx.menuItem.deleteMany({ where: { storeId, linkKind: "CATEGORY", linkRefId: { in: ids } } });
    await tx.category.deleteMany({ where: { storeId, id: { in: ids } } });
    await tx.storeProfile.upsert({ where: { storeId }, create: { storeId, sampleProductsLoaded: false }, update: { sampleProductsLoaded: false } });
  });
  await refreshStoreCollections(storeId);
  return samples.length;
}
