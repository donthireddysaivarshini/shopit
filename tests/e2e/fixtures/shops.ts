/**
 * Makes two complete fashion shops with the same services the dashboard uses:
 *   npx tsx tests/e2e/fixtures/shops.ts <suffix>
 * They use one template and share nothing (milestone A, AC-TPL-01). Prints the addresses as JSON.
 */
import { existsSync } from "node:fs";
import dotenv from "dotenv";
import sharp from "sharp";
import { assertIsolatedTestDatabase } from "../../lib/db-guard";

if (existsSync(".env.test")) dotenv.config({ path: ".env.test", override: true, quiet: true });
assertIsolatedTestDatabase(process.env.DATABASE_URL);

type Look = {
  key: string; name: string; heading: string; sub: string; quote: string; story: string; message: string; colours: Record<string, string>; fonts: Record<string, string>;
  corners: string; buttons: string; logoPosition: string; gap: string; cloth: Record<string, string>; categories: [string, string[]][]; products: { name: string; category: string; price: number; mrp?: number; shape: "kurta" | "saree" | "shirt" | "trouser" }[];
  order: string[]; hidden: string[]; page: { title: string; text: string }; phone: string; ratio: string;
};

const LOOKS: Look[] = [
  {
    key: "one", name: "Vana Handloom", heading: "Colours of the monsoon", sub: "Handwoven cotton and silk", quote: "Woven slowly, worn for years", message: "Free delivery above {free_shipping_threshold}",
    story: "Our weavers work on wooden looms in small villages. Every piece takes days, and no two are quite the same.",
    colours: { primary: "#4a1f2e", primaryText: "#ffffff", accent: "#d9a441", accentText: "#1c1008", background: "#fffaf3", surface: "#f5ebdd", border: "#e4d6c3", text: "#241016", mutedText: "#6b5257" },
    fonts: { headingFont: "cormorant-garamond", bodyFont: "lato", logoFont: "cormorant-garamond", quoteFont: "cormorant-garamond", headingCase: "normal", letterSpacing: "normal", scale: "large" },
    corners: "square", buttons: "square", logoPosition: "center", gap: "normal", ratio: "3/4", cloth: { Maroon: "#7a1f3d", Mustard: "#c98f1e", Leaf: "#3f6b45" },
    categories: [["Sarees", ["Silk Sarees", "Cotton Sarees"]], ["Kurtas", []], ["Sets", []]],
    products: [
      { name: "Leheriya Silk Saree", category: "Silk Sarees", price: 5499, mrp: 6999, shape: "saree" }, { name: "Jamdani Cotton Saree", category: "Cotton Sarees", price: 3299, shape: "saree" },
      { name: "Block Print Kurta", category: "Kurtas", price: 1499, mrp: 1999, shape: "kurta" }, { name: "Chikankari Kurta", category: "Kurtas", price: 2199, shape: "kurta" },
      { name: "Ikat Kurta Set", category: "Sets", price: 2899, mrp: 3499, shape: "kurta" }, { name: "Kota Doria Saree", category: "Cotton Sarees", price: 2799, shape: "saree" },
    ],
    order: ["hero", "categories", "quote-1", "new-arrivals", "story", "customer-love", "promises", "recent"], hidden: [], page: { title: "Our weavers", text: "## Who makes your saree\n\nWe pay by the metre, **before** a piece is sold.\n\n- Cotton from Gujarat\n- Silk from Karnataka" }, phone: "9000000001",
  },
  {
    key: "two", name: "Northline Supply", heading: "Built for the long way round", sub: "Workwear basics in heavy cotton", quote: "Fewer things, better made", message: "New: the canvas range",
    story: "We cut simple clothes from strong cloth and repair what you wear out.",
    colours: { primary: "#0f3d3e", primaryText: "#ffffff", accent: "#ff6b35", accentText: "#1a0b04", background: "#ffffff", surface: "#eef2f1", border: "#d5dddb", text: "#0c1b1b", mutedText: "#4c5d5c" },
    fonts: { headingFont: "work-sans", bodyFont: "inter", logoFont: "work-sans", quoteFont: "work-sans", headingCase: "normal", letterSpacing: "normal", scale: "default" },
    corners: "rounded", buttons: "pill", logoPosition: "left", gap: "normal", ratio: "1/1", cloth: { Slate: "#46545e", Sand: "#c9b28f", Rust: "#a5492a" },
    categories: [["Shirts", []], ["Trousers", []]],
    products: [
      { name: "Canvas Overshirt", category: "Shirts", price: 2499, mrp: 2999, shape: "shirt" }, { name: "Oxford Shirt", category: "Shirts", price: 1799, shape: "shirt" },
      { name: "Work Trouser", category: "Trousers", price: 2299, shape: "trouser" }, { name: "Pleated Trouser", category: "Trousers", price: 2599, mrp: 3199, shape: "trouser" }, { name: "Band Collar Shirt", category: "Shirts", price: 1899, shape: "shirt" },
    ],
    order: ["hero", "new-arrivals", "story", "categories", "journey", "promises", "recent"], hidden: ["quote-1", "customer-love"], page: { title: "Repairs", text: "Send us worn clothes. We mend them **free for two years**.\n\n1. Write to us\n2. Post the parcel" }, phone: "9000000002",
  },
];

const SHAPES = {
  kurta: "M300 150 L230 190 L130 420 L205 455 L250 350 L225 860 L575 860 L550 350 L595 455 L670 420 L570 190 L500 150 Q400 225 300 150 Z",
  shirt: "M290 180 L200 225 L90 470 L175 515 L240 400 L240 780 L560 780 L560 400 L625 515 L710 470 L600 225 L510 180 Q400 250 290 180 Z",
  saree: "M330 130 Q400 175 470 130 L540 300 L500 420 L640 900 L170 900 L300 420 L255 320 Z M300 420 Q470 470 560 260 L640 520 L560 640 Q440 560 290 620 Z",
  trouser: "M270 150 L530 150 L590 880 L460 880 L402 380 L345 880 L210 880 Z",
};

function picture(shape: keyof typeof SHAPES, cloth: string, ground: string, side: boolean, width = 1200, height = 1500) {
  const stripes = Array.from({ length: 14 }, (_, i) => `<path d="M0 ${i * 75} H800" stroke="#fff" stroke-opacity=".13" stroke-width="${side ? 26 : 9}"/>`).join("");
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 800 1000" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${ground}"/><stop offset="1" stop-color="${ground}" stop-opacity=".72"/></linearGradient><clipPath id="c"><path d="${SHAPES[shape]}"/></clipPath></defs><rect width="800" height="1000" fill="#fff"/><rect width="800" height="1000" fill="url(#g)"/><g${side ? ' transform="translate(-160 -120) scale(1.4)"' : ""}><path d="${SHAPES[shape]}" fill="${cloth}"/><g clip-path="url(#c)">${stripes}</g></g></svg>`);
}
const wide = (look: Look) => {
  const [a, b, c] = Object.values(look.cloth);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1030"><rect width="2400" height="1030" fill="${look.colours.surface}"/><rect x="1200" width="1200" height="1030" fill="${a}"/><g transform="translate(1250 40) scale(.95)"><path d="${SHAPES[look.products[0].shape]}" fill="${b}"/></g><g transform="translate(1750 90) scale(.9)"><path d="${SHAPES[look.products[2].shape]}" fill="${c}"/></g></svg>`);
};

async function main() {
  const suffix = process.argv[2] ?? String(Date.now());
  const { prisma } = await import("@/lib/db");
  const { createImageAsset } = await import("@/lib/media");
  const { readProductForm } = await import("@/lib/catalog/product-input");
  const { createProduct } = await import("@/lib/catalog/product-service");
  const { createSystemCollectionsTx, refreshStoreCollections } = await import("@/lib/catalog/collections");
  const { createSystemMenusTx } = await import("@/lib/navigation");
  const { getThemeForEditing, publishTheme, saveThemeDraft } = await import("@/lib/themes/store-themes");
  const template = await prisma.template.findUniqueOrThrow({ where: { key: "fashion" } });
  const result: Record<string, { subdomain: string; name: string; storeId: string }> = {};

  for (const look of LOOKS) {
    const user = await prisma.user.create({ data: { email: `shop-${look.key}-${suffix}@test.local`, name: "Owner", passwordHash: "x" } });
    const subdomain = `shop-${look.key}-${suffix}`;
    const store = await prisma.store.create({
      data: {
        ownerId: user.id, name: look.name, subdomain, templateId: template.id, theme: template.defaultTheme as object, status: "ACTIVE",
        members: { create: { userId: user.id, role: "OWNER" } },
        profile: { create: { businessLegalName: `${look.name} Private Limited`, supportEmail: `hello@${look.key}.example`, supportPhone: look.phone, whatsappNumber: look.phone } },
        policies: { create: [{ slug: "shipping-policy", title: "Shipping policy", contentMd: `${look.name} sends orders within three working days.` }, { slug: "refund-policy", title: "Refund policy", contentMd: "Unused items can come back within seven days." }] },
        pages: { create: { slug: "about", title: look.page.title, contentMd: look.page.text } },
        customFieldDefinitions: { create: [{ scope: "PRODUCT", key: "fabric", label: "Fabric", fieldType: "TEXT" }, { scope: "PRODUCT", key: "care_instructions", label: "Care instructions", fieldType: "TEXTAREA" }] },
        sizeCharts: { create: { name: "Sizes", headers: ["Size", "Chest (in)", "Chest (cm)"], rows: [["S", "36", "91"], ["M", "38", "96"], ["L", "40", "101"]] } },
      },
      include: { sizeCharts: true },
    });
    const storeId = store.id;
    await prisma.$transaction((tx) => createSystemCollectionsTx(tx, storeId));
    const photo = async (svg: Buffer, alt: string, folder = "products") => (await createImageAsset({ storeId, userId: user.id, buffer: await sharp(svg).jpeg({ quality: 90 }).toBuffer(), folder, alt })).id;

    const categories = new Map<string, string>();
    const colours = Object.entries(look.cloth);
    for (const [i, [name, children]] of look.categories.entries()) {
      const sample = look.products.find((p) => p.category === name || children.includes(p.category))!;
      const image = await photo(picture(sample.shape, colours[i % 3][1], look.colours.surface, false, 900, 900), name, "general");
      const parent = await prisma.category.create({ data: { storeId, name, slug: name.toLowerCase(), sortOrder: i, imageMediaId: image, description: `All our ${name.toLowerCase()}.` } });
      categories.set(name, parent.id);
      for (const child of children) categories.set(child, (await prisma.category.create({ data: { storeId, name: child, slug: child.toLowerCase().replace(/ /g, "-"), parentId: parent.id } })).id);
    }

    for (const [n, item] of look.products.entries()) {
      const own = [colours[n % 3], colours[(n + 1) % 3]];
      const media = [];
      for (const [colour, hex] of own) for (const side of [false, true]) media.push({ mediaId: await photo(picture(item.shape, hex, look.colours.surface, side), `${item.name} in ${colour}`), optionName: "Colour", optionValue: colour });
      const form = new FormData();
      const fields = {
        name: item.name, description: `A ${item.name.toLowerCase()} from ${look.name}.\n\n- Made in India\n- Checked by hand`, priceRupees: String(item.price), mrpRupees: String(item.mrp ?? ""), status: "ACTIVE", hsnCode: "6204", gstRatePercent: "5",
        categoryId: categories.get(item.category)!, sizeChartId: store.sizeCharts[0].id, countryOfOrigin: "India", tags: item.shape, mediaJson: JSON.stringify(media),
        optionsJson: JSON.stringify([{ name: "Colour", values: own.map(([value, swatchHex]) => ({ value, swatchHex })) }, { name: "Size", values: ["S", "M", "L"] }]),
        variantsJson: JSON.stringify(own.flatMap(([Colour], c) => ["S", "M", "L"].map((Size, z) => ({ optionValues: { Colour, Size }, priceRupees: item.price, mrpRupees: item.mrp ?? null, inventory: c === 1 && z === 2 ? 0 : z === 1 ? 3 : 12, sku: `${look.key}-${n}-${c}${z}` })))),
        faqsJson: JSON.stringify([{ question: "Will it shrink?", answer: "Wash it cold and it keeps its size." }]),
      };
      for (const [k, v] of Object.entries(fields)) form.set(k, v);
      const { input, error } = readProductForm(form);
      if (error !== null) throw new Error(error);
      const product = await createProduct(storeId, user.id, input, { fabric: "100% cotton", care_instructions: "Wash cold.\nDry in shade." });
      if (n < 2) await prisma.review.createMany({ data: [5, 4].map((rating) => ({ storeId, status: "APPROVED" as const, productId: product.id, authorName: "Asha", rating, comment: "Lovely cloth and stitching.", isVerifiedBuyer: rating === 5 })) });
      await prisma.product.update({ where: { id: product.id }, data: { salesCount: 10 - n } });
    }
    await refreshStoreCollections(storeId);
    const page = await prisma.page.findFirstOrThrow({ where: { storeId } });
    await prisma.$transaction((tx) => createSystemMenusTx(tx, storeId));
    const menus = new Map((await prisma.menu.findMany({ where: { storeId } })).map((m) => [m.handle, m.id]));
    await prisma.menuItem.createMany({
      data: [
        ...look.categories.map(([name], i) => ({ storeId, menuId: menus.get("main-menu")!, label: name, linkKind: "CATEGORY", linkRefId: categories.get(name)!, sortOrder: i })),
        { storeId, menuId: menus.get("main-menu")!, label: look.page.title, linkKind: "PAGE", linkRefId: page.id, sortOrder: 9 },
        { storeId, menuId: menus.get("footer-menu")!, label: "All products", linkKind: "ALL_PRODUCTS", sortOrder: 0 },
      ],
    });

    const { document, revision } = await getThemeForEditing(storeId, "fashion");
    Object.assign(document.settings.colors, look.colours);
    Object.assign(document.settings.typography, look.fonts);
    Object.assign(document.settings.layout, { productGridGap: look.gap });
    Object.assign(document.settings.productCard, { imageRatio: look.ratio });
    document.settings.shape.corners = look.corners;
    document.settings.buttons.shape = look.buttons;
    const { home } = document.templates;
    const hero = home.sections.hero.blocks!["slide-1"].settings;
    Object.assign(hero, { desktopImage: { mediaId: await photo(wide(look), look.heading, "theme"), alt: "" }, mobileImage: { mediaId: await photo(picture(look.products[0].shape, colours[0][1], look.colours.surface, false, 1080, 1350), look.heading, "theme"), alt: "" }, heading: look.heading, subheading: look.sub, textColor: "dark", overlayOpacity: 0 });
    home.sections["quote-1"].settings.quote = look.quote;
    Object.assign(home.sections.story.settings, { heading: "Our story", buttonLabel: "Read more", buttonLink: { kind: "page", id: page.id } });
    Object.assign(Object.values(home.sections.story.blocks!)[0].settings, { quote: look.quote, label: "Since the beginning", text: look.story });
    Object.assign(Object.values(home.sections.journey.blocks!)[0].settings, { title: "First workshop", text: "Two tables and one machine." });
    home.sections.journey.settings.heading = "How we got here";
    Object.assign(Object.values(home.sections["customer-love"].blocks!)[0].settings, { quote: "I wore it to three weddings.", name: "Meera", location: "Pune" });
    for (const id of look.hidden) home.sections[id].disabled = true;
    home.order = [...look.order, ...home.order.filter((id) => !look.order.includes(id))];
    const { header, footer } = document.groups;
    header.sections.header.settings.logoPosition = look.logoPosition;
    header.sections.announcement.blocks!["message-1"].settings.text = look.message;
    Object.assign(Object.values(footer.sections.footer.blocks!).find((b) => b.type === "brand")!.settings, { tagline: look.sub });
    const actor = { storeId, templateKey: "fashion", userId: user.id };
    await saveThemeDraft(actor, document, revision);
    await publishTheme(actor);
    result[look.key] = { subdomain, name: look.name, storeId };
  }
  await prisma.$disconnect();
  console.log(JSON.stringify(result));
}

main().then(() => process.exit(0), (err) => {
  console.error(err);
  process.exit(1);
});
