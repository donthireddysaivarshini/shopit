import type { Prisma } from "@/generated/prisma/client";
import { refreshStoreCollections } from "@/lib/catalog/collections";
import { readProductForm } from "@/lib/catalog/product-input";
import { createProduct } from "@/lib/catalog/product-service";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/store-resolution";
import { setFirstDesign } from "@/lib/themes/store-themes";
import { newSection } from "@/templates/core/document";
import type { ThemeDocument } from "@/templates/core/define";
import { getManifest } from "@/templates/registry";
import { ALL_KITS, STARTER_LOOKS, starterKitFor, type StarterKit, type StarterProduct } from "./kits";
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
function productForm(p: StarterProduct, ids: { category?: string; sizeChart?: string; collections: string[]; photo: (name: StarterPhoto) => string }): FormData {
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
  const options = [
    ...(p.colours ? [{ name: "Colour", values: p.colours.map((c) => ({ value: c.name, swatchHex: c.hex })) }] : []),
    ...(p.sizes ? [{ name: "Size", values: p.sizes }] : []),
  ];
  const media = p.colours ? p.colours.map((c) => ({ mediaId: ids.photo(c.photo), optionName: "Colour", optionValue: c.name })) : p.photos.map((name) => ({ mediaId: ids.photo(name) }));
  const form = new FormData();
  const values = {
    name: p.name, description: p.description, shortDescription: p.short, priceRupees: String(p.price), mrpRupees: String(p.mrp ?? ""), inventory: options.length > 0 ? "0" : "12", status: "ACTIVE",
    countryOfOrigin: "India", tags: p.tags ?? "", categoryId: ids.category ?? "", sizeChartId: p.sizes && ids.sizeChart ? ids.sizeChart : "", mediaJson: JSON.stringify(media),
    optionsJson: JSON.stringify(options), variantsJson: JSON.stringify(options.length > 0 ? rows : []), collectionIdsJson: JSON.stringify(ids.collections),
  };
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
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
        category: categories.find((c) => c.slug === p.category)?.id,
        // The chart has women's sizes, not bangle sizes.
        sizeChart: p.sizes?.includes("M") ? chart?.id : undefined,
        collections: p.bestSeller && bestSellers ? [bestSellers.id] : [],
        photo: (name) => photos.get(name)!,
      })
    );
    if (error !== null) throw new Error(`Starter product "${p.name}": ${error}`);
    const details = Object.fromEntries(Object.entries({ fabric: p.fabric, care_instructions: p.care }).filter(([key, value]) => value && fields.some((f) => f.key === key))) as Record<string, string>;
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

/** The home page of the fashion template, finished: pictures, words and links to this store's own records. */
async function designFashion(storeId: string, document: ThemeDocument): Promise<void> {
  const photos = await addPhotos(storeId, (["hero-wide", "hero-tall", "hero2-wide", "hero2-tall", "loom"] as const).map((name) => ({ name, alt: "", folder: "theme" })));
  const image = (name: StarterPhoto, alt: string) => ({ mediaId: photos.get(name)!, alt });
  const dupattas = await prisma.category.findFirst({ where: { storeId, slug: "dupattas" }, select: { id: true } });

  Object.assign(document.settings.colors, { primary: "#3b1a26", primaryText: "#ffffff", accent: "#e0a93b", accentText: "#1f1208", background: "#fffdfa", surface: "#f6efe6", border: "#e6dccd", text: "#1f1417", mutedText: "#66565a" });
  const { home } = document.templates;
  const slides = home.sections.hero;
  const first = slides.blocks!["slide-1"];
  const second = structuredClone(first);
  Object.assign(first.settings, { desktopImage: image("hero-wide", "Folded sarees in five colours"), mobileImage: image("hero-tall", "Burgundy skirt with a woven border"), heading: "The new season.", subheading: "Sarees, kurtas and festive pieces, chosen one by one.", buttonLabel: "Shop now", buttonLink: { kind: "all_products" }, overlayOpacity: 35 });
  Object.assign(second.settings, { desktopImage: image("hero2-wide", "Twisted dupattas in bright colours"), mobileImage: image("hero2-tall", "Twisted dupattas in bright colours"), heading: "Colour goes with everything", subheading: "Dupattas for plain days.", buttonLabel: "See dupattas", buttonLink: dupattas ? { kind: "category", id: dupattas.id } : { kind: "all_products" }, overlayOpacity: 40 });
  slides.blocks = { "slide-1": first, "slide-2": second };
  slides.blockOrder = ["slide-1", "slide-2"];
  home.sections.categories.settings.desktopColumns = "4";
  home.sections["quote-1"].settings.quote = "Rooted in craft. Worn every day.";
  home.sections["quote-2"].settings.quote = "Every piece has its own hand.";
  Object.assign(home.sections.story.settings, { eyebrow: "Our idea", heading: "Cloth first", image: image("loom", "A handloom with threads in many colours"), buttonLabel: "See all products", buttonLink: { kind: "all_products" } });
  Object.assign(Object.values(home.sections.story.blocks!)[0].settings, { quote: "A good piece of clothing starts long before the needle.", label: "What we look for", text: "We look at the cloth, the colour and the finish, in that order. What feels right in the hand is what gets worn again and again." });
  document.groups.header.sections.announcement.blocks!["message-1"].settings.text = "Free delivery above {free_shipping_threshold}";
  Object.assign(Object.values(document.groups.footer.sections.footer.blocks!).find((b) => b.type === "brand")!.settings, { tagline: "Clothes with a hand in them." });
}

/** Words that would be untrue in a real shop, so only the demo has them. */
function designDemoExtras(document: ThemeDocument): void {
  const { home } = document.templates;
  const manifest = getManifest("fashion")!;
  Object.assign(home.sections.journey.settings, { eyebrow: "Example timeline", heading: "From thread to wardrobe" });
  const stages = [["The thread", "Yarn is dyed in small lots."], ["The loom", "Weavers set the pattern, thread by thread."], ["The needle", "Borders and yokes are finished by hand."], ["Your wardrobe", "Packed, checked and sent to you."]];
  const quotes = [["The colour is even better than in the photo.", "Example customer", "Hyderabad"], ["Fits well, and the size guide was right.", "Example customer", "Pune"], ["I wore it to two weddings already.", "Example customer", "Kochi"]];
  const blocksOf = (type: string, block: string, values: Record<string, unknown>[]) => {
    const base = Object.values(newSection(manifest.sections[type]).blocks!)[0];
    const entries = values.map((v, i) => [`${block}-${i + 1}`, { ...structuredClone(base), settings: { ...base.settings, ...v } }] as const);
    return { blocks: Object.fromEntries(entries), blockOrder: entries.map(([id]) => id) } as Pick<ThemeDocument["templates"]["home"]["sections"][string], "blocks" | "blockOrder">;
  };
  Object.assign(home.sections.journey, blocksOf("brand_timeline", "stage", stages.map(([title, text]) => ({ title, text }))));
  Object.assign(home.sections["customer-love"], blocksOf("testimonials", "testimonial", quotes.map(([quote, name, location]) => ({ quote, name, location }))));
}

/** Everything a new store starts with. Safe to run again: it never replaces what is already there. */
export async function installStarterKit(input: { storeId: string; userId: string; templateKey: string; demo?: boolean }): Promise<void> {
  const { storeId, userId, templateKey, demo = false } = input;
  await addSampleCatalogue(storeId, userId, templateKey);
  await fillMenus(storeId, starterKitFor(templateKey));

  const manifest = getManifest(templateKey);
  if (manifest && templateKey === "fashion") {
    const document = manifest.preset();
    await designFashion(storeId, document);
    if (demo) designDemoExtras(document);
    await setFirstDesign(storeId, templateKey, document);
  } else if (STARTER_LOOKS[templateKey]) {
    const look = { ...STARTER_LOOKS[templateKey], logoUrl: "" };
    await prisma.store.update({ where: { id: storeId }, data: { theme: look } });
  }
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
